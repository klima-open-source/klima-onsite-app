// react-native-fs in Jest: the paths, and file calls that refuse to run. A test
// that needs files passes its own file system (`test-support/node-files.ts`)
// or mocks this module with a factory; nothing silently pretends to write.
// Plain functions, not `jest.fn`: another suite's `resetAllMocks` must not be
// able to turn a refusal into a silent `undefined`.
function unavailable(name) {
  return () =>
    Promise.reject(
      new Error(`react-native-fs.${name} is not available in Jest.`),
    );
}

module.exports = {
  DocumentDirectoryPath: '/documents',
  TemporaryDirectoryPath: '/tmp',
  mkdir: unavailable('mkdir'),
  moveFile: unavailable('moveFile'),
  exists: unavailable('exists'),
  unlink: unavailable('unlink'),
  stat: unavailable('stat'),
  readFile: unavailable('readFile'),
  writeFile: unavailable('writeFile'),
  copyFile: unavailable('copyFile'),
  getFSInfo: unavailable('getFSInfo'),
};
