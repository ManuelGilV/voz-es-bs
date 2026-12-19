import type { File } from 'expo-file-system';
import type { InferenceSession as OrtInferenceSession, Tensor as OrtTensor } from 'onnxruntime-react-native';

import type { Direction } from './types';
import type { InstalledSmall100Model } from './small100Model';
import { findKnownPhraseTranslation } from './offlinePhrasebook';
import { Small100Tokenizer } from './small100Tokenizer';

const DECODER_LAYERS = 3;
const ATTENTION_HEADS = 16;
const HEAD_DIMENSION = 64;
const DECODER_START_ID = 2;
const END_OF_SEQUENCE_ID = 2;
const PAD_ID = 1;
const MAX_SOURCE_TOKENS = 510;
const MAX_GENERATED_TOKENS = 64;

type Small100LanguageTokens = {
  lang_to_id?: Record<string, number>;
};

function nativePath(file: File): string {
  return decodeURIComponent(file.uri.replace(/^file:\/\//u, ''));
}

function disposeOutputMap(
  outputs: Record<string, OrtTensor>,
  keep: ReadonlySet<OrtTensor> = new Set(),
) {
  for (const output of Object.values(outputs)) {
    if (!keep.has(output)) output.dispose();
  }
}

/** Local greedy encoder/decoder runner for the pinned SMaLL-100 int8 export. */
export class Small100Translator {
  private constructor(
    private readonly ort: typeof import('onnxruntime-react-native'),
    private readonly tokenizer: Small100Tokenizer,
    private readonly languageTokens: Record<string, number>,
    private readonly encoder: OrtInferenceSession,
    private readonly decoder: OrtInferenceSession,
  ) {}

  static async create(model: InstalledSmall100Model): Promise<Small100Translator> {
    // Keep this native import lazy so Expo Go can still load the JS screen.
    const ort = await import('onnxruntime-react-native');
    const tokenizer = await Small100Tokenizer.fromFile(model.tokenizer);
    const languageData = JSON.parse(await model.languageTokens.text()) as Small100LanguageTokens;
    const languageTokens = languageData.lang_to_id;

    if (!languageTokens?.es || !languageTokens.bs) {
      throw new Error('El modelo no incluye los códigos de español y bosnio.');
    }

    const options = {
      executionProviders: ['cpu'],
      intraOpNumThreads: 4,
    } as const;

    const encoder = await ort.InferenceSession.create(nativePath(model.encoder), options);
    try {
      const decoder = await ort.InferenceSession.create(nativePath(model.decoder), options);
      return new Small100Translator(ort, tokenizer, languageTokens, encoder, decoder);
    } catch (error) {
      await encoder.release();
      throw error;
    }
  }

  async translate(
    text: string,
    direction: Direction,
    onProgress?: (percent: number) => void,
  ): Promise<string> {
    const cleanText = text.trim();
    if (!cleanText) return '';

    const knownPhrase = findKnownPhraseTranslation(cleanText, direction);
    if (knownPhrase) {
      onProgress?.(100);
      return knownPhrase;
    }

    return this.translateSingle(cleanText, direction, onProgress);
  }

  private async translateSingle(
    cleanText: string,
    direction: Direction,
    onProgress?: (percent: number) => void,
  ): Promise<string> {
    const targetLanguage = direction === 'es-bs' ? 'bs' : 'es';
    const targetToken = this.languageTokens[targetLanguage];
    if (targetToken === undefined) {
      throw new Error(`El modelo no incluye el idioma de destino ${targetLanguage}.`);
    }

    const sourceTokens = this.tokenizer.encode(cleanText);
    if (sourceTokens.length === 0) return '';
    if (sourceTokens.length > MAX_SOURCE_TOKENS) {
      throw new Error('El texto supera el límite local de 510 tokens. Prueba con una frase más corta.');
    }

    const sourceIds = [targetToken, ...sourceTokens, END_OF_SEQUENCE_ID];
    const inputIds = new this.ort.Tensor(
      'int64',
      BigInt64Array.from(sourceIds, (id) => BigInt(id)),
      [1, sourceIds.length],
    );
    const attentionMask = new this.ort.Tensor(
      'int64',
      BigInt64Array.from(sourceIds, () => 1n),
      [1, sourceIds.length],
    );

    let encoderHidden: OrtTensor | null = null;
    const past: Record<string, OrtTensor> = {};

    try {
      const encoderOutputs = (await this.encoder.run({
        input_ids: inputIds,
        attention_mask: attentionMask,
      })) as Record<string, OrtTensor>;
      const encoderOutputName = this.encoder.outputNames[0];
      encoderHidden = encoderOutputs[encoderOutputName] ?? null;
      if (!encoderHidden) throw new Error('ONNX no devolvió la salida del codificador.');
      disposeOutputMap(encoderOutputs, new Set([encoderHidden]));

      for (let layer = 0; layer < DECODER_LAYERS; layer += 1) {
        for (const kind of ['decoder', 'encoder'] as const) {
          for (const key of ['key', 'value'] as const) {
            past[`past_key_values.${layer}.${kind}.${key}`] = new this.ort.Tensor(
              'float32',
              new Float32Array(0),
              [1, ATTENTION_HEADS, 0, HEAD_DIMENSION],
            );
          }
        }
      }

      const outputIds: number[] = [];
      let currentToken = DECODER_START_ID;
      let useCache = false;

      for (let step = 0; step < MAX_GENERATED_TOKENS; step += 1) {
        const stepInput = new this.ort.Tensor(
          'int64',
          BigInt64Array.from([currentToken], (id) => BigInt(id)),
          [1, 1],
        );
        const useCacheTensor = new this.ort.Tensor('bool', [useCache], [1]);
        let decoderOutputs: Record<string, OrtTensor> | null = null;

        try {
          decoderOutputs = (await this.decoder.run({
            encoder_attention_mask: attentionMask,
            input_ids: stepInput,
            encoder_hidden_states: encoderHidden,
            use_cache_branch: useCacheTensor,
            ...past,
          })) as Record<string, OrtTensor>;
        } finally {
          stepInput.dispose();
          useCacheTensor.dispose();
        }

        const logits = decoderOutputs.logits;
        if (!logits || !(logits.data instanceof Float32Array) || logits.dims.length < 3) {
          disposeOutputMap(decoderOutputs);
          throw new Error('ONNX devolvió logits con un formato inesperado.');
        }

        const nextToken = this.argmaxLastToken(logits);
        onProgress?.(Math.min(100, Math.round(((step + 1) / MAX_GENERATED_TOKENS) * 100)));
        if (nextToken === END_OF_SEQUENCE_ID) {
          disposeOutputMap(decoderOutputs);
          break;
        }

        outputIds.push(nextToken);
        if (this.isDegenerate(outputIds)) {
          disposeOutputMap(decoderOutputs);
          break;
        }

        const keep = new Set<OrtTensor>();
        for (let layer = 0; layer < DECODER_LAYERS; layer += 1) {
          for (const key of ['key', 'value'] as const) {
            const decoderPastKey = `past_key_values.${layer}.decoder.${key}`;
            const decoderPresent = decoderOutputs[`present.${layer}.decoder.${key}`];
            if (!decoderPresent) {
              disposeOutputMap(decoderOutputs);
              throw new Error('ONNX no devolvió la memoria de decodificación esperada.');
            }
            past[decoderPastKey].dispose();
            past[decoderPastKey] = decoderPresent;
            keep.add(decoderPresent);

            if (!useCache) {
              const encoderPastKey = `past_key_values.${layer}.encoder.${key}`;
              const encoderPresent = decoderOutputs[`present.${layer}.encoder.${key}`];
              if (!encoderPresent) {
                disposeOutputMap(decoderOutputs, keep);
                throw new Error('ONNX no devolvió la memoria del codificador esperada.');
              }
              past[encoderPastKey].dispose();
              past[encoderPastKey] = encoderPresent;
              keep.add(encoderPresent);
            }
          }
        }

        disposeOutputMap(decoderOutputs, keep);
        currentToken = nextToken;
        useCache = true;
      }

      return this.tokenizer.decode(outputIds);
    } finally {
      inputIds.dispose();
      attentionMask.dispose();
      encoderHidden?.dispose();
      for (const tensor of Object.values(past)) tensor.dispose();
    }
  }

  private argmaxLastToken(logits: OrtTensor): number {
    const values = logits.data as Float32Array;
    const sequenceLength = logits.dims[1];
    const vocabularySize = logits.dims[2];
    const lastRowStart = (sequenceLength - 1) * vocabularySize;
    let bestId = 0;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (let id = 0; id < vocabularySize; id += 1) {
      if (id === PAD_ID) continue;
      const score = values[lastRowStart + id];
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }

    return bestId;
  }

  private isDegenerate(ids: readonly number[]): boolean {
    const count = ids.length;
    if (count >= 6 && ids.slice(-6).every((id) => id === ids[count - 1])) return true;

    for (let period = 2; period <= 4; period += 1) {
      if (count < period * 3) continue;
      let repeats = true;
      for (let offset = 0; offset < period * 2; offset += 1) {
        if (ids[count - 1 - offset] !== ids[count - 1 - offset - period]) {
          repeats = false;
          break;
        }
      }
      if (repeats) return true;
    }

    return false;
  }

  async release(): Promise<void> {
    await Promise.all([this.encoder.release(), this.decoder.release()]);
  }
}
