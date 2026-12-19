# Voz ES-BS — Fase 2: reconocimiento de voz offline

La app graba una frase y la transcribe en el iPhone con `whisper.rn`/whisper.cpp. Esta fase ya necesita código nativo de iOS, por lo que no funciona desde Expo Go. Para este proyecto, GitHub Actions compila un IPA sin firmar en macOS y Sideloadly lo firma en Windows para instalarlo en un iPhone.

## Qué hace hoy y qué falta

- Whisper reconoce voz en español (`es`) o bosnio (`bs`) según el idioma seleccionado. No traduce directamente entre ambos idiomas; su opción de traducción de ASR produciría inglés, por eso está desactivada.
- La traducción es una búsqueda exacta en 14 frases locales. No hay un motor general offline ni servicios/API de traducción en línea. El texto libre se transcribe, pero no se traduce.
- Esta fase no reproduce voz traducida (TTS). No es todavía un intérprete para conversación libre ni debe usarse como único medio para emergencias.

## Compilar e instalar desde Windows

1. Sube el código a la rama `main` de GitHub o abre **Actions → Build unsigned iOS IPA → Run workflow**.
2. Espera a que termine el workflow. Descarga el archivo `.ipa` directamente desde **Artifacts** de la ejecución; no hace falta extraer un ZIP de artefacto.
3. En Windows, conecta el iPhone por USB, abre Sideloadly, selecciona el IPA, inicia sesión con tu Apple ID y pulsa **Start**.
4. En el iPhone, acepta el perfil de desarrollador si iOS lo solicita. Con una cuenta gratuita, la firma caduca a los 7 días. El refresco automático de Sideloadly necesita que el PC esté activo y que el iPhone se conecte por USB o Wi-Fi; no lo des por garantizado durante el viaje si dejas el PC en casa.

El artefacto del workflow está **sin firmar**: Sideloadly lo firma para tu dispositivo. El workflow no necesita Apple ID, certificados, EAS Build, Mac ni Xcode local. La compilación de Release incrusta el bundle JavaScript; el workflow falla si no encuentra `main.jsbundle`, así que la app instalada no necesita Metro ni Expo Go.

## Dependencias nativas y configuración

`npm ci` ejecuta los scripts de instalación normales. `whisper.rn` descarga su framework iOS precompilado y verifica el archivo; el workflow comprueba que `ios/rnwhisper.xcframework` exista antes del prebuild. Luego genera el proyecto iOS con Expo SDK 58 y ejecuta CocoaPods.

La app requiere iOS 16.4 o posterior. El permiso de micrófono se configura mediante el plugin de `expo-audio`; no utiliza `SFSpeechRecognizer`, por lo que no necesita `NSSpeechRecognitionUsageDescription`. `expo-dev-client` permanece entre las dependencias, pero el IPA de Release se prueba por la presencia del bundle embebido y arranca sin conectarse a Metro.

## Descargar el modelo en el iPhone

Pulsa **Descargar** una vez con conexión. La app obtiene el modelo multilingüe `ggml-small-q5_1.bin` (190,085,487 bytes, aproximadamente 181 MiB) desde una revisión fijada de whisper.cpp, comprueba tamaño y SHA-256, y lo conserva en el directorio persistente `Documents/models/` de la app. No lo copies a `assets/` ni al repositorio. La grabación y la inferencia son locales después de descargarlo.

## Estructura principal

```text
voz-es-bs/
├── .github/workflows/build-ipa.yml  # Compilación y validación del IPA sin firma
├── App.tsx                          # Interfaz, permisos, grabación y transcripción
├── app.json                         # Plugin de audio, bundle ID y mínimo de iOS
├── eas.json                         # Configuración antigua; no la usa el workflow
├── package.json                     # Expo SDK 58 y módulos nativos
├── package-lock.json
├── tsconfig.json                     # Tipos compilados de whisper.rn para TS
└── src/
    ├── speech/whisperModel.ts        # Descarga, almacenamiento y verificación
    └── translation/offlinePhrasebook.ts # 14 pares de frases locales
```

## Límites que conviene medir

- No es una transcripción en streaming: primero graba y después reconoce.
- El archivo del modelo ocupa unos 181 MiB, pero esa cifra no representa el pico de RAM durante la inferencia. Se seleccionó `small-q5_1`, se limita a dos hilos y no se activa Extended Virtual Addressing. El contexto permanece cargado mientras la pantalla está abierta para evitar reinicializar Whisper en cada turno; aun así, hay que comprobar cierres por memoria, temperatura y latencia en el iPhone 11 real.
- `whisper.rn` 0.7.4 publica una corrección de acceso al runtime para compatibilidad con RN 0.87. Este proyecto usa RN 0.88; el workflow comprueba la compilación, pero la compatibilidad completa y el comportamiento en el iPhone deben confirmarse con una instalación real.
- Una cuenta Apple gratuita permite hasta tres apps instaladas por dispositivo y perfiles que caducan a los siete días. Si el viaje dura más de siete días y no llevas el PC para renovar la firma, la app puede dejar de abrirse; para uso continuo, valora la membresía de pago de Apple Developer.
- La primera instalación del IPA y la descarga inicial del modelo requieren conexión. Después, la transcripción funciona localmente; las frases fuera de la lista no se traducen.

Valida con la hablante nativa bosnia las 14 frases, y prueba un conjunto de frases nuevas en modo avión antes de confiar en el resultado durante el viaje.
