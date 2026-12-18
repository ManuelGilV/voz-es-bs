import { Directory, File, Paths } from 'expo-file-system';

export const WHISPER_MODEL_NAME = 'ggml-small-q5_1.bin';
export const WHISPER_MODEL_BYTES = 190_085_487;
export const WHISPER_MODEL_SHA256 =
  'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb';
export const WHISPER_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin';

function getModelLocation() {
  const directory = new Directory(Paths.document, 'models');
  const file = new File(directory, WHISPER_MODEL_NAME);
  return { directory, file };
}

/** Returns the persistent local model only when its byte size is complete. */
export function getInstalledWhisperModel(): File | null {
  const { file } = getModelLocation();
  return file.exists && file.size === WHISPER_MODEL_BYTES ? file : null;
}

export async function downloadWhisperModel(
  onProgress: (bytesWritten: number, totalBytes: number) => void,
  signal: AbortSignal,
): Promise<File> {
  const { directory, file } = getModelLocation();
  directory.create({ intermediates: true, idempotent: true });

  if (file.exists && file.size !== WHISPER_MODEL_BYTES) {
    file.delete();
  }

  if (!file.exists) {
    try {
      await File.downloadFileAsync(WHISPER_MODEL_URL, file, {
        idempotent: true,
        signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          onProgress(bytesWritten, totalBytes);
        },
      });
    } catch (error) {
      // Remove a partial download so the next attempt starts with a clean file.
      if (file.exists) file.delete();
      throw error;
    }
  }

  if (!file.exists || file.size !== WHISPER_MODEL_BYTES) {
    if (file.exists) file.delete();
    throw new Error('El archivo descargado no tiene el tamaño esperado.');
  }

  const sha256 = await file.digest('SHA-256');
  if (sha256.toLowerCase() !== WHISPER_MODEL_SHA256) {
    file.delete();
    throw new Error('La verificación del modelo falló. Vuelve a descargarlo.');
  }

  return file;
}
