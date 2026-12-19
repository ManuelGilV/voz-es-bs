import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { sha256 } from '@noble/hashes/sha2.js';

export const SMALL100_MODEL_NAME = 'SMaLL-100 int8';
export const SMALL100_MODEL_REVISION =
  'a0d8498bbf489866eeff5e53b53f6997d2b299db';
export const SMALL100_MODEL_BYTES = 614_868_363;
export const SMALL100_MODEL_SIZE_LABEL = '615 MB';

type ModelFileSpec = {
  name: string;
  relativePath: string[];
  bytes: number;
  sha256: string;
};

const MODEL_FILES: ModelFileSpec[] = [
  {
    name: 'encoder_model.onnx',
    relativePath: ['onnx', 'encoder_model.onnx'],
    bytes: 287_317_499,
    sha256: 'a130f553106646e56c1908094074f354353c45d86b3e8d222b037784035e6dcd',
  },
  {
    name: 'decoder_model_merged.onnx',
    relativePath: ['onnx', 'decoder_model_merged.onnx'],
    bytes: 321_741_340,
    sha256: 'f966ce4f1f484c2307dc007ef0beadc3a1651220c1ff9b33ea8dddbce468a4b0',
  },
  {
    name: 'tokenizer.json',
    relativePath: ['tokenizer.json'],
    bytes: 5_807_639,
    sha256: 'e4fb8024a6278640a0e4a2f813e4ed4e0b531cadb12a54e10283a2ed5faf6bf3',
  },
  {
    name: 'lang_tokens.json',
    relativePath: ['lang_tokens.json'],
    bytes: 1_885,
    sha256: 'c638e65941c57577fff6321d5be72b2b25afc39fde7d6a48adecd2e44b504ddf',
  },
];

const VERIFIED_MANIFEST_NAME = '.verified-model.json';
const VERIFIED_MANIFEST_CONTENT = JSON.stringify({
  revision: SMALL100_MODEL_REVISION,
  files: MODEL_FILES.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })),
});

async function sha256File(file: File): Promise<string> {
  const handle = file.open(FileMode.ReadOnly);
  const hasher = sha256.create();

  try {
    while (true) {
      const chunk = await handle.readBytes(1024 * 1024);
      if (chunk.length === 0) break;
      hasher.update(chunk);
    }

    return Array.from(hasher.digest(), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } finally {
    handle.close();
  }
}

function getModelDirectory() {
  return new Directory(Paths.document, 'models', 'small100', SMALL100_MODEL_REVISION);
}

function getModelFile(spec: ModelFileSpec) {
  return new File(getModelDirectory(), ...spec.relativePath);
}

export type InstalledSmall100Model = {
  encoder: File;
  decoder: File;
  tokenizer: File;
  languageTokens: File;
};

/** Treat the model as installed only with its verified manifest and full file sizes. */
export function getInstalledSmall100Model(): InstalledSmall100Model | null {
  const manifest = new File(getModelDirectory(), VERIFIED_MANIFEST_NAME);
  if (!manifest.exists) return null;

  try {
    if (manifest.textSync() !== VERIFIED_MANIFEST_CONTENT) return null;
  } catch {
    return null;
  }

  const files = MODEL_FILES.map((spec) => getModelFile(spec));
  if (files.some((file, index) => !file.exists || file.size !== MODEL_FILES[index].bytes)) {
    return null;
  }

  return {
    encoder: files[0],
    decoder: files[1],
    tokenizer: files[2],
    languageTokens: files[3],
  };
}

/** Downloads pinned model assets into persistent app Documents storage. */
export async function downloadSmall100Model(
  onProgress: (bytesWritten: number, totalBytes: number) => void,
  signal: AbortSignal,
): Promise<InstalledSmall100Model> {
  const directory = getModelDirectory();
  directory.create({ intermediates: true, idempotent: true });
  new Directory(directory, 'onnx').create({ intermediates: true, idempotent: true });
  const manifest = new File(directory, VERIFIED_MANIFEST_NAME);
  if (manifest.exists) manifest.delete();

  let completedBytes = 0;
  const totalBytes = SMALL100_MODEL_BYTES;

  for (const spec of MODEL_FILES) {
    const file = getModelFile(spec);
    const partialFile = new File(getModelDirectory(), `${spec.name}.part`);
    if (file.exists && file.size === spec.bytes) {
      if ((await sha256File(file)) === spec.sha256) {
        completedBytes += spec.bytes;
        onProgress(completedBytes, totalBytes);
        continue;
      }
    }

    if (file.exists) file.delete();
    if (partialFile.exists) partialFile.delete();
    const url = `https://huggingface.co/casawolice/small100-onnx/resolve/${SMALL100_MODEL_REVISION}/${spec.relativePath.join('/')}`;

    try {
      await File.downloadFileAsync(url, partialFile, {
        idempotent: true,
        signal,
        onProgress: ({ bytesWritten }) => {
          onProgress(completedBytes + bytesWritten, totalBytes);
        },
      });

      if (!partialFile.exists || partialFile.size !== spec.bytes) {
        throw new Error(`El archivo ${spec.name} no tiene el tamaño esperado.`);
      }

      if ((await sha256File(partialFile)) !== spec.sha256) {
        throw new Error(`El hash SHA-256 de ${spec.name} no coincide con el modelo fijado.`);
      }

      // Publish only a fully downloaded file. Both paths are in the same
      // Documents directory, so the final filename is never a partial download.
      await partialFile.move(file, { overwrite: true });
    } catch (error) {
      if (partialFile.exists) partialFile.delete();
      throw error;
    }

    if (!file.exists || file.size !== spec.bytes) {
      if (file.exists) file.delete();
      throw new Error(`El archivo ${spec.name} no tiene el tamaño esperado.`);
    }

    completedBytes += spec.bytes;
    onProgress(completedBytes, totalBytes);
  }

  manifest.create({ intermediates: true, overwrite: true });
  await manifest.write(VERIFIED_MANIFEST_CONTENT);
  const installed = getInstalledSmall100Model();
  if (!installed) throw new Error('No se pudo verificar el modelo SMaLL-100.');
  return installed;
}
