/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
// The gate remembers its one start for the whole process, so each test loads
// the gate, React and every mocked service afresh (see `beforeEach`).
type TestRendererModule = typeof import('react-test-renderer');
let React: typeof import('react');
let Text: typeof import('react-native').Text;
let TestRenderer: TestRendererModule;
let act: TestRendererModule['act'];
let FacialGate: typeof import('../../src/facial/FacialGate').default;
let locationService: typeof import('../../src/facial/services/LocationService').locationService;
let initialize: jest.Mock;
let loadModels: jest.Mock;

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ goBack: jest.fn(), canGoBack: () => true }),
}));
jest.mock('../../src/facial/services/DatabaseService', () => ({
  databaseService: {
    initialize: jest.fn(),
    purgeOldSyncedRegistros: jest.fn(),
  },
}));
// The navigator pulls the camera's native module, which Jest cannot load; the gate and the services stay real.
jest.mock('../../src/facial/navigation/FacialNavigator', () => () => null);
jest.mock('../../src/facial/services/BackendService', () => ({
  publishPendingRegistros: jest.fn(),
}));
jest.mock('../../src/facial/services/MLService', () => ({
  mlService: { loadModels: jest.fn() },
}));
jest.mock('../../src/facial/services/LocationService', () => ({
  locationService: { startWatch: jest.fn(), stopWatch: jest.fn() },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const root = path.resolve(__dirname, '..', '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

const mounted: import('react-test-renderer').ReactTestRenderer[] = [];

afterEach(() => {
  act(() => {
    mounted.splice(0).forEach(renderer => renderer.unmount());
  });
});

beforeEach(() => {
  jest.resetModules();
  React = require('react');
  Text = require('react-native').Text;
  TestRenderer = require('react-test-renderer');
  act = TestRenderer.act;
  FacialGate = require('../../src/facial/FacialGate').default;
  locationService =
    require('../../src/facial/services/LocationService').locationService;
  initialize = require('../../src/facial/services/DatabaseService')
    .databaseService.initialize;
  loadModels = require('../../src/facial/services/MLService').mlService
    .loadModels;
  jest.clearAllMocks();
  initialize.mockResolvedValue(undefined);
  loadModels.mockResolvedValue(undefined);
});

describe('what starts when the app starts', () => {
  it('nothing outside src/facial triggers the model load or opens its database at app start', () => {
    // Every module of the Klima side, loaded the way the app loads it.
    for (const folder of ['onsite', 'shell', 'platform', 'ui', 'day']) {
      for (const file of sourceFiles(path.join(root, 'src', folder))) {
        jest.isolateModules(() => {
          require(file);
        });
      }
    }

    expect(initialize).not.toHaveBeenCalled();
    expect(loadModels).not.toHaveBeenCalled();
    expect(locationService.startWatch).not.toHaveBeenCalled();
  });

  it('loading the attendance module and its bridge starts nothing until the gate is mounted or the bridge is asked', () => {
    jest.isolateModules(() => {
      require('../../src/facial/FacialGate');
      require('../../src/facial/bridge');
    });

    expect(initialize).not.toHaveBeenCalled();
    expect(loadModels).not.toHaveBeenCalled();
  });

  it('a gate that never finishes does not stop the rest of the app', async () => {
    loadModels.mockReturnValue(new Promise(() => {}));
    let renderer!: import('react-test-renderer').ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <>
          <Text>el resto de la app</Text>
          <FacialGate>
            <Text>asistencia</Text>
          </FacialGate>
        </>,
      );
    });
    mounted.push(renderer);

    expect(
      renderer.root.findAllByType(Text).map(n => n.props.children),
    ).toContain('el resto de la app');
    expect(JSON.stringify(renderer.toJSON())).toContain('el resto de la app');
  });

  it('a database that does not open, or models that fail, never throw out of the module', async () => {
    initialize.mockRejectedValue(new Error('no abre'));
    loadModels.mockRejectedValue(new Error('no carga'));
    let renderer!: import('react-test-renderer').ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <>
          <Text>el resto de la app</Text>
          <FacialGate>
            <Text>asistencia</Text>
          </FacialGate>
        </>,
      );
    });
    mounted.push(renderer);

    const rendered = JSON.stringify(renderer.toJSON());
    expect(rendered).toContain('el resto de la app');
    expect(rendered).not.toContain('asistencia"');
  });
});
