# Voz ES-BS — voz y traducción libre offline

La app transcribe audio con Whisper, traduce texto libre entre español y bosnio con SMaLL-100 y puede leer la traducción con las voces locales de iOS. La transcripción, la traducción y la síntesis de voz ocurren en el dispositivo. La primera descarga de los modelos de reconocimiento y traducción, y de las voces de iOS que quieras usar, requiere conexión.

## Qué hace esta fase

- Permite escribir o dictar una frase en español o bosnio.
- Traduce texto libre con SMaLL-100 y aplica equivalencias locales exactas a frases habituales del glosario.
- Traduce directamente listas cortas de frases conocidas separadas por comas, sin llamar al modelo.
- Al terminar una transcripción, intenta traducir el texto automáticamente.
- Permite escuchar la traducción con una voz instalada de iOS y detener la reproducción.
- Guarda SMaLL-100 en `Documents/models/small100/<revision>/` para mantenerlo después de cerrar la app.
- Empieza a cargar Whisper mientras grabas para que el modelo esté listo al detener la frase.
- Libera Whisper antes de traducir y el traductor antes de empezar otra grabación para reducir la memoria simultánea.

El texto que se traduce puede incluir errores de transcripción. La calidad concreta español↔bosnio debe revisarse con la hablante nativa, especialmente en nombres, expresiones, frases muy breves y vocabulario especializado. No es una traducción certificada ni sirve como único apoyo en emergencias.

## Modelo de traducción

La app usa la exportación int8 ONNX de SMaLL-100, que incluye los códigos `es` y `bs` y hace traducción directa entre idiomas. Los cuatro archivos se descargan desde una revisión fijada del repositorio `casawolice/small100-onnx`; pesan en conjunto 614,868,363 bytes (aprox. 586 MiB / 615 MB decimal). Antes de publicar cada archivo, la app comprueba tamaño y SHA-256 en bloques de 1 MiB, lo mueve desde `.part` y escribe un manifiesto de verificación. Guarda el modelo en `Documents`, no en la caché temporal; después de descargarlo, traducir no requiere red.

El modelo es una IA de traducción local especializada, no un servicio en la nube ni un LLM genérico. Su salida usa decodificación greedy: cada paso elige el token con mayor puntuación, lo que reduce cómputo, pero puede simplificar u omitir contenido. El glosario exacto corrige frases conocidas, entre ellas `Buenos días` → `Dobro jutro` y `Buenas tardes` → `Dobar dan`; el modelo sigue atendiendo las demás frases y oraciones. `Buenas noches` queda fuera del glosario porque puede ser un saludo de tarde-noche (`Dobro veče`) o una despedida (`Laku noć`), según el contexto.

La exportación y el modelo están bajo MIT. Los avisos de SMaLL-100, el tokenizer y la biblioteca de hashes están en `THIRD_PARTY_NOTICES.md`.

Argos Translate no se usa porque su índice oficial actual no ofrece paquetes con bosnio. NLLB-200 distilled 600M sí admite español y bosnio y es el candidato que conviene comparar para mejorar la precisión; no es un reemplazo directo: exige adaptar el tokenizador y el decodificador ONNX, ocupa aproximadamente 0.9 GB en una exportación int8 de referencia y su licencia es CC-BY-NC-4.0. No hay garantía de que sea más rápido ni de que mejore cada frase español↔bosnio; hay que medirlo con ejemplos revisados por una hablante nativa. Los modelos compactos QVAC EuroNano consultados no incluyen bosnio.

## Lectura en voz alta

La app usa `expo-speech` y el sintetizador integrado de iOS. Apple genera el audio en el dispositivo; no se envía el texto a un servidor. La voz debe estar disponible en el iPhone. Para bosnio, la app prefiere una voz bosnia y, si no aparece, prueba croata y luego serbia. La voz aproximada se anuncia en pantalla; no se convierte en una voz bosnia nativa. Si iOS ofrece esas voces pero no las tienes instaladas, descárgalas en **Ajustes → Accesibilidad → Contenido leído (o Leer y hablar) → Voces**. Para español, selecciona una voz cuyo idioma empiece por `es`.

En iPhone físico, `expo-speech` puede no sonar con el interruptor de silencio activado; apágalo y sube el volumen multimedia. La reproducción usa la salida normal del teléfono, que suele ser el altavoz si no hay auriculares conectados.

## Menor espera al hablar

Al empezar a grabar, la app carga Whisper mientras la persona habla. Al detener, muestra el progreso que informa Whisper en vez de dejar el botón sin respuesta. La transcripción usa cuatro hilos y decodificación greedy (`beamSize: 1`, `bestOf: 1`) para priorizar rapidez. Greedy puede reducir algo la precisión frente a una búsqueda más amplia; verifica en especial nombres propios, frases cortas y bosnio. La traducción local también usa decodificación greedy, con cuatro hilos de ONNX Runtime. El tiempo real depende del iPhone, la duración de la frase y la carga del dispositivo.

## Expo Go y compilación para iPhone

La traducción de texto libre con ONNX Runtime y la integración de voz son nativas. La lista exacta de frases usa JavaScript y puede probarse en Expo Go; el flujo completo **requiere el IPA**. La versión npm 1.24.3 todavía contiene el acceso a `RCTCxxBridge`, retirado en React Native 0.88, y no instala el JSI por la ruta TurboModule. `patch-package` conserva una adaptación de `OnnxruntimeModule` a `RCTTurboModuleWithJSIBindings`; `npm ci` la aplica automáticamente.

El podspec npm deja `onnxruntime-c` sin versión y CocoaPods resuelve una versión que intenta descargar desde un host que actualmente falla TLS. El workflow prepara el pod local desde `Microsoft.ML.OnnxRuntime` 1.30.0, fijado a su SHA-512 oficial de NuGet, y un config plugin lo añade al Podfile después de cada `prebuild --clean`. El archivo descargado solo vive durante el build y está excluido de Git.

Este repositorio compila el IPA sin firma en GitHub Actions, sin Mac ni Xcode local. El flujo mantiene `macos-26`, Xcode 26.6, `npm ci` con scripts, el selector `VozESBS`, la comprobación de `main.jsbundle` y `archive: false`. Los errores de preparación del pod y de `pod install` se adjuntan como logs.

1. En GitHub, abre **Actions → Build unsigned iOS IPA → Run workflow** (o sube los cambios a `main`).
2. Descarga el artefacto `.ipa` de la ejecución.
3. En Windows, firma e instala el IPA con Sideloadly.

Para cambios solo de JavaScript/TypeScript también hace falta otro IPA con el flujo actual, porque el workflow empaqueta el bundle de producción dentro de la app. La cuenta Apple gratuita mantiene el límite previo de firma de siete días.

## Preparar el proyecto desde Windows

Desde la carpeta del proyecto:

```powershell
npm ci
npm run typecheck
```

Luego genera el IPA mediante el workflow de GitHub Actions descrito arriba. No añadas los pesos ONNX a `assets/` ni al repositorio: la app los descarga una vez al almacenamiento persistente del iPhone.

La descarga verifica SHA-256 contra el commit fijado, no solo el tamaño. Los archivos parciales no se reconocen como instalados y pueden reintentarse desde la pantalla. Los archivos ya presentes se vuelven a verificar si falta el manifiesto. Para borrar y volver a descargar el modelo, elimina los datos de la app y vuelve a instalarla.

## Flujo de memoria

Los dos modelos no se mantienen cargados juntos: después de transcribir, la app llama `release()` en Whisper antes de cargar ONNX Runtime; al volver a grabar, libera las dos sesiones ONNX antes de cargar Whisper. La traducción usa CPU con cuatro hilos, límite de 510 tokens de contenido más los tokens especiales y hasta 64 tokens generados. La separación reduce el pico de memoria, pero no garantiza que iOS no cierre la app en un iPhone 11 de 4 GB: la exportación ocupa 615 MB en disco y las sesiones, cachés y audio requieren memoria adicional.

La comprobación de TypeScript y `expo config` no compilan CocoaPods ni Xcode. En Windows, `expo prebuild --platform ios` no genera el proyecto iOS; el build de macOS aún debe confirmar que el Pod local enlaza y que la adaptación TurboModule compila. Antes de usarla durante un viaje, valida en el iPhone 11: descarga, modo avión, frases cortas y cotidianas en ambas direcciones, memoria/temperatura y calidad con la hablante nativa. El plan de respaldo inmediato es Whisper con el vocabulario fijo que ya se probó.

## Estructura principal

```text
voz-es-bs/
├── .github/workflows/build-ipa.yml
├── App.tsx
├── app.json                         # Plugin ONNX y pod local
├── package.json                     # Expo SDK 58, Whisper, ONNX y patch-package
├── package-lock.json
├── THIRD_PARTY_NOTICES.md
├── patches/
│   └── onnxruntime-react-native+1.24.3.patch
├── plugins/
│   └── with-local-onnxruntime-c.js
├── scripts/
│   └── prepare-onnxruntime-ios.sh
├── vendor/onnxruntime-c/
│   └── onnxruntime-c.podspec       # El XCFramework se genera en CI, no se sube a Git
└── src/
    ├── speech/whisperModel.ts       # Descarga y verificación de Whisper
    └── translation/
        ├── offlinePhrasebook.ts     # Equivalencias exactas y listas cortas de frases
        ├── small100Model.ts         # Descarga persistente y hash SHA-256
        ├── small100Tokenizer.ts     # Tokenización SentencePiece-BPE
        ├── small100Translator.ts    # ONNX encoder + decodificación greedy
        └── types.ts                 # Dirección español↔bosnio
```
