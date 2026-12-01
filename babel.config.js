module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    // zod 4 (shared with the web domain) ships `export * as x from`, which the React Native preset does not transform.
    '@babel/plugin-transform-export-namespace-from',
    'react-native-worklets-core/plugin',
    'react-native-reanimated/plugin', // must be last
  ],
};
