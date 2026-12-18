# Voz ES-BS — Fase 2: reconocimiento de voz offline

La app conserva el prototipo de frases de la Fase 1 y añade grabación por turnos y transcripción local con `whisper.rn`/whisper.cpp. Esta fase **ya no se ejecuta en Expo Go**: `whisper.rn` contiene código nativo y necesita un development build de iOS.

La frase se graba como WAV mono PCM de 16 kHz y 16 bits. Whisper recibe `es` o `bs` según el idioma de entrada seleccionado. El audio se procesa en el iPhone; la app no lo sube a un servicio. La traducción sigue siendo la lista pequeña de frases guardadas de la Fase 1, no una traducción libre.

## Requisito de firma de iOS

Con Windows y sin Mac, EAS debe firmar el development build para instalarlo en un iPhone. Para esa firma necesitas Apple Developer Program de pago. Una cuenta Apple gratuita no puede firmar en EAS un build para un iPhone físico; el perfil gratuito de 7 días requiere Xcode en un Mac. Expo Go tampoco puede cargar `whisper.rn`.

## Preparar el proyecto en Windows

Abre PowerShell en la carpeta `voz-es-bs` y ejecuta:

```powershell
npm install
npm install --global eas-cli
eas login
eas build:configure
eas device:create
eas build --profile development --platform ios
```

`eas device:create` registra el iPhone para la distribución interna. Sigue el enlace de instalación que entrega EAS y acepta el modo de desarrollador de iOS si el teléfono lo solicita. La primera compilación configura y firma el proyecto con el equipo de Apple autorizado.

Después, para trabajar a diario, inicia el servidor local de JavaScript:

```powershell
npx expo start --dev-client
```

Abre la app Voz ES-BS instalada (no Expo Go) y conéctala al servidor. Los cambios de JavaScript se reflejan sin crear otra app nativa. Si agregas o cambias un módulo nativo o un plugin de configuración, genera e instala otro development build con `eas build --profile development --platform ios`.

Mientras la app se conecta a Metro en modo desarrollo, el iPhone y el PC necesitan una conexión de red local. El motor y el modelo no necesitan internet para transcribir una vez descargado el modelo. Para probar el funcionamiento completamente aislado de Metro, habrá que generar más adelante un build con JavaScript embebido.

## Descargar el modelo en el iPhone

En la pantalla, pulsa **Descargar** una vez con conexión. La app guarda y verifica `ggml-small-q5_1.bin` (190,085,487 bytes; unos 181 MiB) en el directorio persistente de documentos de la app, bajo `models/`. Si la descarga se interrumpe, se elimina el archivo parcial y se puede reintentar.

El enlace de descarga está fijado a una revisión del repositorio de whisper.cpp y la app comprueba tamaño y SHA-256 antes de aceptar el modelo. No copies el modelo dentro de `assets/`: se descarga al dispositivo, así no aumenta el tamaño del binario de instalación.

## Estructura

```text
voz-es-bs/
├── App.tsx                         # pantalla, permisos, grabación y flujo de transcripción
├── app.json                        # plugin de audio y permiso del micrófono
├── eas.json                        # perfil development para EAS
├── package.json                    # expo-audio, expo-file-system, whisper.rn
├── tsconfig.json
└── src/
    ├── speech/
    │   └── whisperModel.ts         # descarga, almacenamiento y verificación del modelo
    └── translation/
        └── offlinePhrasebook.ts    # catálogo local de frases de Fase 1
```

## Probar la Fase 2

1. Instala el development build de EAS en tu iPhone.
2. Descarga el modelo desde la propia pantalla una vez.
3. Selecciona Español o Bosanski, pulsa **Hablar y transcribir**, concede acceso al micrófono y di una frase.
4. Pulsa **Detener y transcribir**. El texto reconocido aparece en el campo de entrada. Si coincide con una frase guardada, también aparece su traducción.
5. Activa modo avión y repite la prueba. Para separar el funcionamiento offline de la conexión a Metro, usa un build con JavaScript embebido en una fase posterior.

## Límites conocidos en esta fase

- Esta versión no escucha en streaming: primero graba y después transcribe.
- Whisper small cuantizado ocupa alrededor de 181 MiB. El consumo de RAM supera el tamaño del archivo mientras se ejecuta; en teléfonos antiguos se medirá la latencia y la memoria antes de reducir el modelo a `base-q5_1`.
- El bosnio tiene menos datos de entrenamiento que idiomas grandes. Revisa con la hablante nativa los resultados con acentos regionales, nombres propios y ruido.
- Las traducciones permanecen restringidas al catálogo local; una frase reconocida que no esté en él no se traduce.
- La primera instalación de dependencias, el primer development build y la descarga inicial del modelo requieren conexión. Una vez instalado el código con su bundle y el modelo, la captura y la inferencia son locales.

## Siguiente fase

La Fase 3 incorpora TTS offline con voces locales. Se mantendrá el development build y se verificará qué voces bosnias/croatas/serbias y españolas se pueden distribuir con licencia adecuada.
