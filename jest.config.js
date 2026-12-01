module.exports = {
  preset: '@react-native/jest-preset',
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/web/'],
  modulePathIgnorePatterns: [
    '<rootDir>/.android-sdk',
    '<rootDir>/.jdk',
    '<rootDir>/web/node_modules',
    '<rootDir>/web/.nuxt',
    '<rootDir>/web/.output',
  ],
  transformIgnorePatterns: [
    'node_modules/(?!(react-native|@react-native|react-native-reanimated|react-native-vision-camera|react-native-worklets-core|react-native-fast-tflite|@shopify/react-native-skia|react-native-paper|react-native-vector-icons|@react-navigation|op-sqlite|@react-native-async-storage)/)',
  ],
  moduleNameMapper: {
    'react-native-reanimated/plugin': '<rootDir>/__mocks__/babelPluginStub.js',
    'react-native-worklets-core/plugin': '<rootDir>/__mocks__/babelPluginStub.js',
    // One copy of ofetch, as Metro and tsc resolve it: `web/app/core/errors.ts`
    // tests `instanceof FetchError`, which fails across two copies.
    '^ofetch$': '<rootDir>/node_modules/ofetch',
    '^~/(.*)$': '<rootDir>/web/app/$1',
  },
};
