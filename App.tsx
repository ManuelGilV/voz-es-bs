import { useEffect, useRef, useState } from 'react';
import {
  AudioModule,
  AudioQuality,
  IOSOutputFormat,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import * as Speech from 'expo-speech';
import { VoiceQuality, type Voice } from 'expo-speech';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  downloadWhisperModel,
  getInstalledWhisperModel,
  WHISPER_MODEL_BYTES,
  WHISPER_MODEL_NAME,
} from './src/speech/whisperModel';
import type { Direction } from './src/translation/types';
import { findKnownPhraseTranslation } from './src/translation/offlinePhrasebook';
import {
  downloadSmall100Model,
  getInstalledSmall100Model,
  SMALL100_MODEL_NAME,
  SMALL100_MODEL_SIZE_LABEL,
} from './src/translation/small100Model';
import { Small100Translator } from './src/translation/small100Translator';

const MAX_CHARACTERS = 500;
const MODEL_SIZE_LABEL = `${Math.round(WHISPER_MODEL_BYTES / 1_000_000)} MB`;

type TranslationStatus =
  | 'needs-model'
  | 'downloading'
  | 'ready'
  | 'loading'
  | 'translating';

// Whisper works best with mono, 16 kHz, 16-bit PCM WAV on this file-based path.
const RECORDING_OPTIONS = {
  extension: '.wav',
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 256_000,
  android: {
    extension: '.m4a',
    sampleRate: 16_000,
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
  },
  ios: {
    extension: '.wav',
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    sampleRate: 16_000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm' },
} satisfies RecordingOptions;

type SpeechStatus =
  | 'needs-model'
  | 'downloading'
  | 'ready'
  | 'recording'
  | 'transcribing';

type PlaybackStatus = 'idle' | 'starting' | 'speaking';

type TranslationVoice = {
  voice: Voice;
  description: string;
};

function normalizedLocale(language: string) {
  return language.toLowerCase().replace(/_/gu, '-');
}

function bestVoice(voices: Voice[], matches: (locale: string) => boolean) {
  return voices
    .filter((voice) => matches(normalizedLocale(voice.language)))
    .sort((left, right) => {
      const quality = (voice: Voice) =>
        voice.quality === VoiceQuality.Enhanced ? 1 : 0;
      return quality(right) - quality(left);
    })[0];
}

function selectTranslationVoice(voices: Voice[], direction: Direction): TranslationVoice | null {
  if (direction === 'es-bs') {
    const bosnian = bestVoice(voices, (locale) => /^bs(?:-|$)/u.test(locale));
    if (bosnian) return { voice: bosnian, description: 'bosnia' };

    const croatian = bestVoice(voices, (locale) => /^hr(?:-|$)/u.test(locale));
    if (croatian) return { voice: croatian, description: 'croata (aproximación al bosnio)' };

    const serbian = bestVoice(voices, (locale) => /^sr(?:-|$)/u.test(locale));
    if (serbian) return { voice: serbian, description: 'serbia (aproximación al bosnio)' };
    return null;
  }

  const spanish = bestVoice(voices, (locale) => /^es(?:-|$)/u.test(locale));
  if (!spanish) return null;
  return { voice: spanish, description: 'española' };
}

// Keep whisper.rn as a dynamic import: its iOS native module is not included
// in Expo Go and is available only in the installed iOS app build.
async function loadWhisperContext(modelUri: string) {
  // whisper.rn 0.7.4 exposes its root entry through the "index" subpath.
  const { initWhisper } = await import('whisper.rn/index');
  return initWhisper({ filePath: modelUri, useGpu: true });
}

type WhisperContext = Awaited<ReturnType<typeof loadWhisperContext>>;

export default function App() {
  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const whisperContextRef = useRef<WhisperContext | null>(null);
  const whisperLoadPromiseRef = useRef<Promise<WhisperContext> | null>(null);
  const translatorRef = useRef<Small100Translator | null>(null);
  const downloadControllerRef = useRef<AbortController | null>(null);
  const translationDownloadControllerRef = useRef<AbortController | null>(null);
  const playbackRequestRef = useRef(0);

  const [direction, setDirection] = useState<Direction>('es-bs');
  const [input, setInput] = useState('');
  const [translation, setTranslation] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [modelReady, setModelReady] = useState(
    () => getInstalledWhisperModel() !== null,
  );
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>(() =>
    getInstalledWhisperModel() ? 'ready' : 'needs-model',
  );
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [translationModelReady, setTranslationModelReady] = useState(
    () => getInstalledSmall100Model() !== null,
  );
  const [translationStatus, setTranslationStatus] = useState<TranslationStatus>(() =>
    getInstalledSmall100Model() ? 'ready' : 'needs-model',
  );
  const [translationDownloadPercent, setTranslationDownloadPercent] = useState(0);
  const [translationProgress, setTranslationProgress] = useState(0);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('idle');
  const [transcriptionPercent, setTranscriptionPercent] = useState(0);

  const sourceLanguage = direction === 'es-bs' ? 'Español' : 'Bosanski';
  const targetLanguage = direction === 'es-bs' ? 'Bosanski' : 'Español';
  const isBusy =
    speechStatus === 'downloading' ||
    speechStatus === 'recording' ||
    speechStatus === 'transcribing' ||
    translationStatus === 'downloading' ||
    translationStatus === 'loading' ||
    translationStatus === 'translating';
  const isIos = Platform.OS === 'ios';
  const nativeSpeechAvailable =
    isIos && Constants.executionEnvironment !== 'storeClient';
  const nativeTranslationAvailable =
    isIos && Constants.executionEnvironment !== 'storeClient';
  const knownPhraseTranslation = findKnownPhraseTranslation(input, direction);
  const canTranslate =
    Boolean(knownPhraseTranslation) ||
    (translationModelReady && nativeTranslationAvailable);
  const allModelsReady = modelReady && translationModelReady;

  useEffect(
    () => () => {
      downloadControllerRef.current?.abort();
      translationDownloadControllerRef.current?.abort();
      void Speech.stop();
      void releaseWhisperContext();
      void releaseTranslator();
    },
    [],
  );

  async function releaseWhisperContext() {
    let context = whisperContextRef.current;
    if (!context && whisperLoadPromiseRef.current) {
      try {
        context = await whisperLoadPromiseRef.current;
      } catch {
        // The caller can retry loading Whisper on the next recording.
      }
    }
    whisperContextRef.current = null;
    if (context) await context.release().catch(() => undefined);
  }

  async function getWhisperContext(modelUri: string) {
    if (whisperContextRef.current) return whisperContextRef.current;

    let pending = whisperLoadPromiseRef.current;
    if (!pending) {
      pending = loadWhisperContext(modelUri);
      whisperLoadPromiseRef.current = pending;
    }

    try {
      const context = await pending;
      whisperContextRef.current = context;
      return context;
    } finally {
      if (whisperLoadPromiseRef.current === pending) {
        whisperLoadPromiseRef.current = null;
      }
    }
  }

  async function stopSpokenTranslation() {
    playbackRequestRef.current += 1;
    await Speech.stop().catch(() => undefined);
    setPlaybackStatus('idle');
  }

  async function playTranslation() {
    if (!translation) return;

    const requestId = playbackRequestRef.current + 1;
    playbackRequestRef.current = requestId;
    setPlaybackStatus('starting');
    setMessage('Buscando una voz instalada en el iPhone…');

    try {
      const voices = await Speech.getAvailableVoicesAsync();
      if (playbackRequestRef.current !== requestId) return;

      const selected = selectTranslationVoice(voices, direction);
      if (!selected) {
        setPlaybackStatus('idle');
        setMessage(
          direction === 'es-bs'
            ? 'Este iPhone no ofrece una voz bosnia, croata ni serbia. Descarga una voz croata en Ajustes para escuchar esta traducción.'
            : 'Este iPhone no ofrece una voz española. Descarga una voz española en Ajustes para escuchar esta traducción.',
        );
        return;
      }

      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });
      if (playbackRequestRef.current !== requestId) return;

      setMessage(`Reproduciendo con voz ${selected.description}.`);
      Speech.speak(translation, {
        voice: selected.voice.identifier,
        language: selected.voice.language,
        useApplicationAudioSession: true,
        rate: 0.48,
        pitch: 1,
        volume: 1,
        onStart: () => {
          if (playbackRequestRef.current === requestId) setPlaybackStatus('speaking');
        },
        onDone: () => {
          if (playbackRequestRef.current === requestId) setPlaybackStatus('idle');
        },
        onStopped: () => {
          if (playbackRequestRef.current === requestId) setPlaybackStatus('idle');
        },
        onError: (error) => {
          if (playbackRequestRef.current === requestId) {
            setPlaybackStatus('idle');
            setMessage(`No se pudo reproducir la voz: ${error.message}`);
          }
        },
      });
    } catch (error) {
      if (playbackRequestRef.current === requestId) {
        setPlaybackStatus('idle');
        const detail = error instanceof Error ? ` ${error.message}` : '';
        setMessage(`No se pudo iniciar la reproducción.${detail}`);
      }
    }
  }

  async function releaseTranslator() {
    const translator = translatorRef.current;
    translatorRef.current = null;
    if (translator) await translator.release().catch(() => undefined);
  }

  function changeDirection(nextDirection: Direction) {
    if (isBusy) return;
    if (playbackStatus !== 'idle') void stopSpokenTranslation();
    setDirection(nextDirection);
    setInput('');
    setTranslation(null);
    setMessage('');
    Keyboard.dismiss();
  }

  async function translate(text = input) {
    if (playbackStatus !== 'idle') await stopSpokenTranslation();
    Keyboard.dismiss();
    setTranslation(null);
    setMessage('');

    const cleanInput = text.trim();
    if (!cleanInput) {
      setMessage('Escribe una frase en español o bosnio para traducirla.');
      return;
    }

    const knownPhrase = findKnownPhraseTranslation(cleanInput, direction);
    if (knownPhrase) {
      setTranslation(knownPhrase);
      setTranslationProgress(100);
      setMessage('Traducción local de una frase habitual lista.');
      return;
    }

    if (!nativeTranslationAvailable) {
      setMessage('La traducción local necesita el IPA instalado; Expo Go no incluye ONNX Runtime.');
      return;
    }

    setTranslationProgress(0);

    const model = getInstalledSmall100Model();
    if (!model) {
      setTranslationModelReady(false);
      setTranslationStatus('needs-model');
      setMessage('Descarga primero el modelo de traducción; después podrá funcionar sin conexión.');
      return;
    }

    try {
      // Whisper and the translation model are large. Keep only one loaded at a time.
      await releaseWhisperContext();

      let translator = translatorRef.current;
      if (!translator) {
        setTranslationStatus('loading');
        setMessage('Cargando el traductor local en este iPhone…');
        translator = await Small100Translator.create(model);
        translatorRef.current = translator;
      }

      setTranslationStatus('translating');
      setMessage('Traduciendo en el dispositivo, sin enviar el texto a internet…');
      const result = await translator.translate(cleanInput, direction, (percent) => {
        setTranslationProgress(percent);
        setMessage(`Traduciendo en el dispositivo… ${percent}%`);
      });
      setTranslation(result || 'No se obtuvo una traducción. Prueba con otra frase.');
      setMessage('Traducción local lista. Comprueba los matices con una hablante nativa.');
    } catch (error) {
      const detail = error instanceof Error ? ` (${error.message})` : '';
      setMessage(`No se pudo ejecutar el traductor local. Prueba una frase más corta.${detail}`);
      await releaseTranslator();
    } finally {
      setTranslationStatus(getInstalledSmall100Model() ? 'ready' : 'needs-model');
    }
  }

  async function applyRecognizedText(text: string) {
    const cleanText = text.trim();
    if (!cleanText) {
      setMessage('No se detectó una frase. Prueba de nuevo hablando cerca del micrófono.');
      return;
    }

    setInput(cleanText.slice(0, MAX_CHARACTERS));
    setTranslation(null);
    await translate(cleanText);
  }

  async function startRecording() {
    if (!isIos) {
      setMessage('La integración de voz de esta fase está preparada para iPhone.');
      return;
    }
    if (!nativeSpeechAvailable) {
      setMessage('Expo Go no incluye whisper.rn. Instala el IPA para iPhone con Sideloadly para usar Whisper.');
      return;
    }
    const model = getInstalledWhisperModel();
    if (!modelReady || !model) {
      setMessage('Descarga primero el modelo de voz con conexión a internet.');
      return;
    }

    try {
      if (playbackStatus !== 'idle') await stopSpokenTranslation();
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setMessage(
          permission.canAskAgain
            ? 'Da permiso al micrófono para grabar una frase.'
            : 'El micrófono está bloqueado. Activa su permiso para esta app en Ajustes del iPhone.',
        );
        return;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await releaseTranslator();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setTranslation(null);
      setMessage('Grabando y preparando el reconocimiento en segundo plano…');
      setSpeechStatus('recording');
      // Load Whisper while the user is speaking so model startup does not add
      // another pause after they tap Stop. The translator was released above.
      void getWhisperContext(model.uri).catch(() => undefined);
    } catch {
      setMessage('No se pudo iniciar la grabación. Comprueba el permiso del micrófono.');
      setSpeechStatus('ready');
    }
  }

  async function stopAndTranscribe() {
    setSpeechStatus('transcribing');
    setTranscriptionPercent(0);
    setMessage('Preparando la transcripción local…');
    Keyboard.dismiss();
    let audioUri: string | null = null;

    try {
      await recorder.stop();
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });
      audioUri = recorder.uri;
      const model = getInstalledWhisperModel();

      if (!audioUri) throw new Error('No se encontró el archivo de audio.');
      if (!model) throw new Error('El modelo de Whisper no está instalado.');

      setTranscriptionPercent(0);
      const context = await getWhisperContext(model.uri);

      setMessage('Reconociendo voz en el dispositivo…');
      const { promise } = context.transcribe(audioUri, {
        language: direction === 'es-bs' ? 'es' : 'bs',
        translate: false,
        // Greedy decoding and four threads reduce latency on the iPhone's A13.
        maxThreads: 4,
        beamSize: 1,
        bestOf: 1,
        temperature: 0,
        onProgress: (progress) => {
          setTranscriptionPercent(Math.max(0, Math.min(100, Math.round(progress))));
          setMessage(`Reconociendo voz en el dispositivo… ${Math.round(progress)}%`);
        },
      });
      const result = await promise;
      await applyRecognizedText(result.result);
    } catch (error) {
      const detail = error instanceof Error ? ` (${error.message})` : '';
      setMessage(`No se pudo transcribir el audio. Prueba una frase más corta.${detail}`);
    } finally {
      if (audioUri) {
        try {
          new File(audioUri).delete();
        } catch {
          // A cache cleanup failure must not block the next recording.
        }
      }
      setSpeechStatus('ready');
    }
  }

  async function downloadModel() {
    if (!isIos) {
      setMessage('El modelo de voz de esta fase está preparado para iPhone.');
      return;
    }
    if (!nativeSpeechAvailable) {
      setMessage('Instala primero el IPA para iPhone con Sideloadly; Expo Go no puede usar el modelo nativo.');
      return;
    }

    const controller = new AbortController();
    downloadControllerRef.current = controller;
    setSpeechStatus('downloading');
    setDownloadPercent(0);
    setMessage('Descargando el modelo. Puedes cancelar y continuar más tarde.');

    try {
      await downloadWhisperModel((bytesWritten, totalBytes) => {
        const denominator = totalBytes > 0 ? totalBytes : WHISPER_MODEL_BYTES;
        setDownloadPercent(Math.min(100, Math.floor((bytesWritten / denominator) * 100)));
      }, controller.signal);
      setModelReady(true);
      setSpeechStatus('ready');
      setMessage('Modelo instalado y verificado. La transcripción ya funciona sin conexión.');
    } catch (error) {
      const cancelled = error instanceof Error && error.name === 'AbortError';
      setMessage(
        cancelled
          ? 'Descarga cancelada.'
          : 'No se pudo descargar el modelo. Comprueba la conexión y vuelve a intentarlo.',
      );
      const installed = getInstalledWhisperModel() !== null;
      setModelReady(installed);
      setSpeechStatus(installed ? 'ready' : 'needs-model');
    } finally {
      downloadControllerRef.current = null;
    }
  }

  async function downloadTranslationModel() {
    if (!nativeTranslationAvailable) {
      setMessage('Instala primero el IPA para iPhone con Sideloadly; Expo Go no incluye ONNX Runtime.');
      return;
    }

    const controller = new AbortController();
    translationDownloadControllerRef.current = controller;
    setTranslationStatus('downloading');
    setTranslationDownloadPercent(0);
    setMessage('Descargando el modelo de traducción (~615 MB). La descarga solo se hace una vez.');

    try {
      await downloadSmall100Model((bytesWritten, totalBytes) => {
        setTranslationDownloadPercent(
          Math.min(100, Math.floor((bytesWritten / totalBytes) * 100)),
        );
      }, controller.signal);
      setTranslationModelReady(true);
      setTranslationStatus('ready');
      setMessage('Modelo de traducción instalado. El texto se traducirá localmente, incluso sin conexión.');
    } catch (error) {
      const cancelled = error instanceof Error && error.name === 'AbortError';
      setMessage(
        cancelled
          ? 'Descarga del traductor cancelada.'
          : 'No se pudo descargar el traductor. Comprueba el espacio disponible y la conexión.',
      );
      const installed = getInstalledSmall100Model() !== null;
      setTranslationModelReady(installed);
      setTranslationStatus(installed ? 'ready' : 'needs-model');
    } finally {
      translationDownloadControllerRef.current = null;
    }
  }

  function cancelDownload() {
    downloadControllerRef.current?.abort();
  }

  function cancelTranslationDownload() {
    translationDownloadControllerRef.current?.abort();
  }

  function clear() {
    if (playbackStatus !== 'idle') void stopSpokenTranslation();
    setInput('');
    setTranslation(null);
    setMessage('');
    Keyboard.dismiss();
  }

  const speechButtonLabel =
    speechStatus === 'recording'
      ? 'Detener y transcribir'
      : speechStatus === 'transcribing'
        ? `Reconociendo ${transcriptionPercent}%…`
        : 'Hablar y transcribir';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>↔</Text>
          </View>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>ESPAÑOL · BOSANSKI</Text>
            <Text style={styles.title}>Traductor de bolsillo</Text>
          </View>
        </View>

        <View style={styles.offlineBanner}>
          <View style={[styles.offlineDot, !allModelsReady && styles.offlineDotPending]} />
          <Text style={styles.offlineText}>
            {allModelsReady
              ? 'Voz y traducción listas sin conexión'
              : modelReady
                ? 'Voz offline; instala el traductor'
                : translationModelReady
                  ? 'Traducción offline; instala voz'
                  : 'Instala los modelos para usar el modo offline'}
          </Text>
          <Text style={styles.phaseTag}>FASE 4</Text>
        </View>

        <View style={styles.modelCard}>
          <View style={styles.modelCopy}>
            <Text style={styles.cardLabel}>TRADUCCIÓN LIBRE OFFLINE</Text>
            <Text style={styles.modelDescription}>
              {!isIos
                ? 'La traducción local de esta fase está preparada para iPhone.'
                : !nativeTranslationAvailable
                  ? 'Instala el IPA para iPhone con Sideloadly; Expo Go no incluye ONNX Runtime.'
                  : translationModelReady
                    ? `${SMALL100_MODEL_NAME} está guardado en este iPhone (${SMALL100_MODEL_SIZE_LABEL}).`
                    : `Descarga única de ${SMALL100_MODEL_NAME} (${SMALL100_MODEL_SIZE_LABEL}). Requiere internet.`}
            </Text>
          </View>
          {!nativeTranslationAvailable ? (
            <Text style={styles.buildRequiredLabel}>USA IPA</Text>
          ) : translationStatus === 'downloading' ? (
            <View style={styles.downloadActions}>
              <Text style={styles.downloadPercent}>{translationDownloadPercent}%</Text>
              <Pressable accessibilityRole="button" onPress={cancelTranslationDownload}>
                <Text style={styles.cancelText}>Cancelar</Text>
              </Pressable>
            </View>
          ) : translationStatus === 'loading' || translationStatus === 'translating' ? (
            <ActivityIndicator color="#137A58" />
          ) : translationModelReady ? (
            <Text style={styles.readyLabel}>LISTO</Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={downloadTranslationModel}
              style={[styles.downloadButton, isBusy && styles.downloadButtonDisabled]}
            >
              <Text style={styles.downloadButtonText}>Descargar</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.modelCard}>
          <View style={styles.modelCopy}>
            <Text style={styles.cardLabel}>RECONOCIMIENTO DE VOZ</Text>
            <Text style={styles.modelDescription}>
              {!isIos
                ? 'La integración de voz de esta fase está preparada para iPhone.'
                : !nativeSpeechAvailable
                  ? 'Instala el IPA para iPhone con Sideloadly para descargar y ejecutar Whisper.'
                  : modelReady
                ? `${WHISPER_MODEL_NAME} está guardado en este iPhone (${MODEL_SIZE_LABEL}).`
                : `Descarga única de ${WHISPER_MODEL_NAME} (${MODEL_SIZE_LABEL}). Requiere internet.`}
            </Text>
          </View>
          {!nativeSpeechAvailable ? (
            <Text style={styles.buildRequiredLabel}>USA IPA</Text>
          ) : speechStatus === 'downloading' ? (
            <View style={styles.downloadActions}>
              <Text style={styles.downloadPercent}>{downloadPercent}%</Text>
              <Pressable accessibilityRole="button" onPress={cancelDownload}>
                <Text style={styles.cancelText}>Cancelar</Text>
              </Pressable>
            </View>
          ) : modelReady ? (
            <Text style={styles.readyLabel}>LISTO</Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={downloadModel}
              style={styles.downloadButton}
            >
              <Text style={styles.downloadButtonText}>Descargar</Text>
            </Pressable>
          )}
        </View>

        <Text style={styles.sectionLabel}>IDIOMA DE ENTRADA</Text>
        <View style={styles.directionCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: direction === 'es-bs', disabled: isBusy }}
            disabled={isBusy}
            onPress={() => changeDirection('es-bs')}
            style={[styles.languageChoice, direction === 'es-bs' && styles.languageChoiceSelected]}
          >
            <Text style={styles.flag}>🇪🇸</Text>
            <Text style={[styles.languageText, direction === 'es-bs' && styles.languageTextSelected]}>
              Hablo español
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cambiar dirección de traducción"
            disabled={isBusy}
            onPress={() => changeDirection(direction === 'es-bs' ? 'bs-es' : 'es-bs')}
            style={styles.swapButton}
          >
            <Text style={styles.swapIcon}>⇄</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: direction === 'bs-es', disabled: isBusy }}
            disabled={isBusy}
            onPress={() => changeDirection('bs-es')}
            style={[styles.languageChoice, direction === 'bs-es' && styles.languageChoiceSelected]}
          >
            <Text style={styles.flag}>🇧🇦</Text>
            <Text style={[styles.languageText, direction === 'bs-es' && styles.languageTextSelected]}>
              Govorim bosanski
            </Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled:
              !modelReady ||
              !nativeSpeechAvailable ||
              speechStatus === 'downloading' ||
              speechStatus === 'transcribing' ||
              translationStatus === 'downloading' ||
              translationStatus === 'loading' ||
              translationStatus === 'translating',
          }}
          disabled={
            !modelReady ||
            !nativeSpeechAvailable ||
            speechStatus === 'downloading' ||
            speechStatus === 'transcribing' ||
            translationStatus === 'downloading' ||
            translationStatus === 'loading' ||
            translationStatus === 'translating'
          }
          onPress={speechStatus === 'recording' ? stopAndTranscribe : startRecording}
          style={[
            styles.speechButton,
            speechStatus === 'recording' && styles.speechButtonRecording,
            (!modelReady ||
              !nativeSpeechAvailable ||
              speechStatus === 'downloading' ||
              speechStatus === 'transcribing' ||
              translationStatus === 'downloading' ||
              translationStatus === 'loading' ||
              translationStatus === 'translating') &&
              styles.speechButtonDisabled,
          ]}
        >
          {speechStatus === 'transcribing' ? (
            <ActivityIndicator color="#FFFFFF" style={styles.speechSpinner} />
          ) : (
            <Text style={styles.micIcon}>{speechStatus === 'recording' ? '■' : '●'}</Text>
          )}
          <Text style={styles.speechButtonText}>{speechButtonLabel}</Text>
        </Pressable>
        <Text style={styles.speechHint}>
          {isIos
            ? nativeSpeechAvailable
              ? 'La primera vez solicita permiso para usar el micrófono. El audio se procesa en el iPhone.'
              : 'Expo Go no incluye el módulo Whisper. Abre esta app desde el IPA instalado con Sideloadly.'
            : 'Esta fase de voz está preparada para iPhone.'}
        </Text>

        <View style={styles.card}>
          <View style={styles.cardHeading}>
            <Text style={styles.cardLabel}>{sourceLanguage.toUpperCase()}</Text>
            <Text style={styles.characterCount}>{input.length}/{MAX_CHARACTERS}</Text>
          </View>
          <TextInput
            accessibilityLabel={`Texto en ${sourceLanguage}`}
            editable={!isBusy}
            multiline
            maxLength={MAX_CHARACTERS}
            onChangeText={(value) => {
              if (playbackStatus !== 'idle') void stopSpokenTranslation();
              setInput(value);
              setTranslation(null);
              setMessage('');
            }}
            placeholder={direction === 'es-bs' ? 'Habla o escribe en español…' : 'Govorite ili pišite na bosanskom…'}
            placeholderTextColor="#8A91A0"
            returnKeyType="default"
            style={styles.input}
            textAlignVertical="top"
            value={input}
          />
          {input.length > 0 && (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={clear}
              style={styles.clearButton}
            >
              <Text style={styles.clearButtonText}>Borrar texto</Text>
            </Pressable>
          )}
        </View>

        {!!message && <Text accessibilityLiveRegion="polite" style={styles.statusMessage}>{message}</Text>}

        <Pressable
          accessibilityRole="button"
          disabled={!input.trim() || !canTranslate || isBusy}
          onPress={() => translate()}
          style={[
            styles.translateButton,
            (!input.trim() || !canTranslate || isBusy) &&
              styles.translateButtonDisabled,
          ]}
        >
          <Text style={styles.translateButtonText}>
            {translationStatus === 'loading'
              ? 'Cargando traductor…'
              : translationStatus === 'translating'
                ? `Traduciendo ${translationProgress}%…`
                : 'Traducir texto libre'}
          </Text>
          <Text style={styles.translateButtonArrow}>→</Text>
        </Pressable>

        <View style={[styles.card, styles.resultCard]}>
          <Text style={styles.cardLabel}>{targetLanguage.toUpperCase()}</Text>
          {translation ? (
            <>
              <Text accessibilityLiveRegion="polite" style={styles.translationText}>
                {translation}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  playbackStatus === 'idle' ? 'Escuchar traducción por el altavoz' : 'Detener voz'
                }
                accessibilityState={{ disabled: isBusy }}
                disabled={isBusy}
                onPress={() => {
                  if (playbackStatus === 'idle') void playTranslation();
                  else void stopSpokenTranslation();
                }}
                style={[styles.speakerButton, isBusy && styles.speakerButtonDisabled]}
              >
                <Text style={styles.speakerIcon}>
                  {playbackStatus === 'idle' ? '🔊' : '■'}
                </Text>
                <Text style={styles.speakerButtonText}>
                  {playbackStatus === 'starting'
                    ? 'Preparando voz…'
                    : playbackStatus === 'speaking'
                      ? 'Detener voz'
                      : 'Escuchar traducción'}
                </Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.resultPlaceholder}>La traducción aparecerá aquí.</Text>
          )}
        </View>

        <Text style={styles.footnote}>
          Whisper reconoce la voz y SMaLL-100 traduce en el iPhone. La lectura en voz alta usa voces instaladas en iOS; si falta bosnio, prueba una voz croata o serbia. Para oírla, desactiva el modo silencio del iPhone.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F6FA',
  },
  page: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 36,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 18,
  },
  brandMark: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#DAF3EA',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  brandMarkText: {
    color: '#117A5A',
    fontSize: 28,
    fontWeight: '700',
  },
  headerCopy: {
    flex: 1,
  },
  eyebrow: {
    color: '#617067',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  title: {
    color: '#17221D',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  offlineBanner: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    marginBottom: 14,
    borderRadius: 12,
    backgroundColor: '#E8F7F1',
  },
  offlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#198A61',
    marginRight: 8,
  },
  offlineDotPending: {
    backgroundColor: '#D18B1D',
  },
  offlineText: {
    color: '#23644D',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  phaseTag: {
    color: '#397B63',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  modelCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E4E8EE',
    padding: 14,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
  },
  modelCopy: {
    flex: 1,
    paddingRight: 10,
  },
  modelDescription: {
    color: '#667486',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  readyLabel: {
    color: '#137A58',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  buildRequiredLabel: {
    color: '#A56B17',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  downloadActions: {
    alignItems: 'flex-end',
  },
  downloadPercent: {
    color: '#137A58',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 4,
  },
  cancelText: {
    color: '#667486',
    fontSize: 11,
    fontWeight: '700',
  },
  downloadButton: {
    backgroundColor: '#EAF6F0',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  downloadButtonText: {
    color: '#17694D',
    fontSize: 12,
    fontWeight: '800',
  },
  downloadButtonDisabled: {
    opacity: 0.55,
  },
  sectionLabel: {
    color: '#6E7785',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.1,
    marginBottom: 9,
  },
  directionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E8EBF0',
  },
  languageChoice: {
    flex: 1,
    minHeight: 54,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    paddingHorizontal: 5,
  },
  languageChoiceSelected: {
    backgroundColor: '#EAF6F0',
  },
  flag: {
    fontSize: 17,
    marginRight: 7,
  },
  languageText: {
    color: '#657080',
    fontSize: 12,
    fontWeight: '600',
  },
  languageTextSelected: {
    color: '#17694D',
    fontWeight: '800',
  },
  swapButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F2F4F7',
  },
  swapIcon: {
    color: '#526070',
    fontSize: 19,
    fontWeight: '700',
  },
  speechButton: {
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: '#137A58',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  speechButtonRecording: {
    backgroundColor: '#B44444',
  },
  speechButtonDisabled: {
    backgroundColor: '#9ABDAF',
  },
  micIcon: {
    color: '#FFFFFF',
    fontSize: 16,
    marginRight: 10,
  },
  speechSpinner: {
    marginRight: 10,
  },
  speechButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  speakerButton: {
    alignSelf: 'flex-start',
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginTop: 16,
    borderRadius: 12,
    backgroundColor: '#EAF6F0',
  },
  speakerButtonDisabled: {
    opacity: 0.55,
  },
  speakerIcon: {
    color: '#17694D',
    fontSize: 16,
    marginRight: 8,
  },
  speakerButtonText: {
    color: '#17694D',
    fontSize: 13,
    fontWeight: '800',
  },
  speechHint: {
    color: '#7D8794',
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 7,
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E4E8EE',
    padding: 16,
    marginBottom: 12,
  },
  cardHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardLabel: {
    color: '#737D8A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  characterCount: {
    color: '#9098A4',
    fontSize: 11,
  },
  input: {
    minHeight: 112,
    color: '#1C2631',
    fontSize: 17,
    lineHeight: 25,
    padding: 0,
  },
  clearButton: {
    alignSelf: 'flex-end',
    paddingTop: 8,
  },
  clearButtonText: {
    color: '#667486',
    fontSize: 12,
    fontWeight: '600',
  },
  statusMessage: {
    color: '#667486',
    fontSize: 12,
    lineHeight: 18,
    marginTop: -4,
    marginBottom: 10,
    paddingHorizontal: 3,
  },
  translateButton: {
    minHeight: 52,
    borderRadius: 15,
    backgroundColor: '#4B6477',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  translateButtonDisabled: {
    backgroundColor: '#AEB8C1',
  },
  translateButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    marginRight: 9,
  },
  translateButtonArrow: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
  },
  resultCard: {
    minHeight: 112,
    marginBottom: 21,
  },
  translationText: {
    color: '#17221D',
    fontSize: 20,
    lineHeight: 29,
    fontWeight: '600',
    marginTop: 14,
  },
  resultPlaceholder: {
    color: '#8A91A0',
    fontSize: 15,
    lineHeight: 22,
    marginTop: 14,
  },
  footnote: {
    color: '#7D8794',
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    paddingHorizontal: 5,
  },
});
