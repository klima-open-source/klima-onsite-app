// react-native-image-resizer in Jest: `createResizedImage` as the native code
// behaves (1.4.5) — a new file named by the library, `<uuid>.JPEG`, in the
// folder it was given — written with Node's fs, with every call recorded and
// the ways it fails, set by the test:
//
// - `__fail(error)`: the phone could not decode or shrink the photo (out of
//   memory on a low-end phone, a damaged file);
// - `__writes(content)`: what the shrunk file holds ('' for an empty one).
//
// Plain functions, not `jest.fn` (see the react-native-fs mock).
const fs = require('fs');
const path = require('path');

let calls = [];
let failure = null;
let content = 'shrunk jpeg';
let made = 0;

async function createResizedImage(...args) {
  calls.push(args);
  const [uri, width, height, , , , outputPath] = args;
  if (failure) throw failure;
  const source = uri.replace(/^file:\/\//, '');
  if (!fs.existsSync(source))
    throw new Error('Unable to load source image from path');
  made += 1;
  const file = path.join(outputPath, `resized-${made}.JPEG`);
  fs.writeFileSync(file, content);
  return {
    path: file,
    uri: `file://${file}`,
    name: path.basename(file),
    size: fs.statSync(file).size,
    width,
    height: Math.round((height * 3) / 4),
  };
}

module.exports = {
  __esModule: true,
  default: { createResizedImage },
  __fail(error) {
    failure = error;
  },
  __writes(next) {
    content = next;
  },
  __calls: () => calls,
  __reset() {
    calls = [];
    failure = null;
    content = 'shrunk jpeg';
    made = 0;
  },
};
