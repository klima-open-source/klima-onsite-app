const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { createWebResolver } = require('./scripts/metro-resolve-web');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaultConfig = getDefaultConfig(__dirname);

const config = {
  resolver: {
    assetExts: [...defaultConfig.resolver.assetExts, 'tflite', 'onnx'],
    blockList: [].concat(defaultConfig.resolver.blockList, [
      /\/web\/node_modules\/.*/,
      /\/web\/\.nuxt\/.*/,
      /\/web\/\.output\/.*/,
      /\/web\/\.vercel\/.*/,
    ]),
    resolveRequest: createWebResolver(__dirname),
  },
};

module.exports = mergeConfig(defaultConfig, config);
