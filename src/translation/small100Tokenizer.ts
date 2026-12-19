/**
 * SentencePiece-BPE tokenizer for SMaLL-100.
 *
 * The implementation is a TypeScript port of the small tokenizer published
 * with casawolice/small100-onnx, adapted to Expo's persistent file API. The
 * source repository and its MIT license are recorded in ATTRIBUTIONS.md.
 */
import { File } from 'expo-file-system';

type TokenizerJson = {
  model?: {
    vocab?: Record<string, number>;
    merges?: Array<string | string[]>;
  };
  added_tokens?: Array<{ id?: number; special?: boolean }>;
};

export class Small100Tokenizer {
  private static readonly metaspace = '▁';

  private constructor(
    private readonly vocab: Map<string, number>,
    private readonly idToToken: string[],
    private readonly mergeRanks: Map<string, number>,
    private readonly specialIds: Set<number>,
    private readonly unknownId: number,
  ) {}

  static async fromFile(file: File): Promise<Small100Tokenizer> {
    const raw = JSON.parse(await file.text()) as TokenizerJson;
    const model = raw.model;
    if (!model?.vocab || !model.merges) {
      throw new Error('El tokenizer SMaLL-100 no tiene vocabulario o merges.');
    }

    const vocab = new Map<string, number>();
    let maxId = 0;
    for (const [token, id] of Object.entries(model.vocab)) {
      vocab.set(token, id);
      maxId = Math.max(maxId, id);
    }

    const idToToken = Array.from({ length: maxId + 1 }, () => '');
    for (const [token, id] of vocab) idToToken[id] = token;

    const mergeRanks = new Map<string, number>();
    model.merges.forEach((merge, rank) => {
      const key = typeof merge === 'string' ? merge : `${merge[0]} ${merge[1]}`;
      mergeRanks.set(key, rank);
    });

    const specialIds = new Set<number>();
    for (const addedToken of raw.added_tokens ?? []) {
      if (addedToken.special && typeof addedToken.id === 'number') {
        specialIds.add(addedToken.id);
      }
    }

    return new Small100Tokenizer(
      vocab,
      idToToken,
      mergeRanks,
      specialIds,
      vocab.get('<unk>') ?? 3,
    );
  }

  /** Returns subword IDs only; the translator adds the target language and EOS. */
  encode(text: string): number[] {
    const ids: number[] = [];
    let previousWasUnknown = false;
    const normalized = text.normalize('NFKC');

    for (const word of normalized.trim().split(/\s+/u)) {
      if (!word) continue;
      for (const piece of this.bpe(`${Small100Tokenizer.metaspace}${word}`)) {
        const id = this.vocab.get(piece);
        if (id === undefined) {
          if (!previousWasUnknown) ids.push(this.unknownId);
          previousWasUnknown = true;
        } else {
          ids.push(id);
          previousWasUnknown = false;
        }
      }
    }

    return ids;
  }

  /** Converts generated subword IDs to text and removes SentencePiece markers. */
  decode(ids: readonly number[]): string {
    let text = '';
    for (const id of ids) {
      if (this.specialIds.has(id)) continue;
      const token = this.idToToken[id];
      if (token) text += token;
    }
    return text.split(Small100Tokenizer.metaspace).join(' ').trim();
  }

  private bpe(word: string): string[] {
    const pieces = Array.from(word);
    if (pieces.length < 2) return pieces;

    while (true) {
      let bestRank = Number.POSITIVE_INFINITY;
      let bestIndex = -1;

      for (let index = 0; index < pieces.length - 1; index += 1) {
        const rank = this.mergeRanks.get(`${pieces[index]} ${pieces[index + 1]}`);
        if (rank !== undefined && rank < bestRank) {
          bestRank = rank;
          bestIndex = index;
        }
      }

      if (bestIndex < 0) break;
      pieces[bestIndex] += pieces[bestIndex + 1];
      pieces.splice(bestIndex + 1, 1);
    }

    return pieces;
  }
}
