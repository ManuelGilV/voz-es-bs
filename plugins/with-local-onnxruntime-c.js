const { createRunOncePlugin, withDangerousMod } = require('@expo/config-plugins');
const generateCode = require('@expo/config-plugins/build/utils/generateCode');
const fs = require('node:fs');
const path = require('node:path');

const POD_LINE = "  pod 'onnxruntime-c', :path => '../vendor/onnxruntime-c'";

function withLocalOnnxruntimeCPod(config) {
  return withDangerousMod(config, [
    'ios',
    (config) => {
      const podfilePath = path.join(config.modRequest.platformProjectRoot, 'Podfile');
      const contents = fs.readFileSync(podfilePath, 'utf8');

      if (contents.includes(POD_LINE)) return config;

      const result = generateCode.mergeContents({
        src: contents,
        newSrc: POD_LINE,
        tag: 'with-local-onnxruntime-c',
        anchor: /^target.+do$/m,
        offset: 1,
        comment: '  # with-local-onnxruntime-c',
      });

      if (!result.didMerge) {
        throw new Error('No se pudo añadir el pod local onnxruntime-c al Podfile.');
      }

      fs.writeFileSync(podfilePath, result.contents);
      return config;
    },
  ]);
}

module.exports = createRunOncePlugin(
  withLocalOnnxruntimeCPod,
  'with-local-onnxruntime-c',
  '1.0.0',
);
