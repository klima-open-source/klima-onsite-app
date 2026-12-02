import path from 'path';

const { createWebResolver } = require('../../scripts/metro-resolve-web');

const root = path.resolve(__dirname, '..', '..');

function setup() {
  const resolveRequest = jest.fn(() => ({ type: 'empty' }));
  const context = { resolveRequest };
  const resolve = createWebResolver(root);
  return { resolveRequest, context, resolve };
}

describe('metro web resolver', () => {
  it('maps ~/ to web/app', () => {
    const { resolveRequest, context, resolve } = setup();
    resolve(context, '~/core/errors', 'android');
    expect(resolveRequest).toHaveBeenCalledWith(
      context,
      path.join(root, 'web', 'app', 'core', 'errors'),
      'android',
    );
  });

  it('refuses ~~/server from the native app with a clear error', () => {
    const { context, resolve } = setup();
    expect(() =>
      resolve(context, '~~/server/utils/auth-api', 'android'),
    ).toThrow(/servidor de Klima/);
  });

  it('leaves every other import to Metro', () => {
    const { resolveRequest, context, resolve } = setup();
    resolve(context, 'react-native', 'ios');
    resolve(context, './local', 'ios');
    expect(resolveRequest).toHaveBeenNthCalledWith(
      1,
      context,
      'react-native',
      'ios',
    );
    expect(resolveRequest).toHaveBeenNthCalledWith(
      2,
      context,
      './local',
      'ios',
    );
  });
});
