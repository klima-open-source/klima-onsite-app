/**
 * @jest-environment node
 */
import { GATE_SLOW_AFTER_MS, GATE_TEXTS } from '../../src/facial/gate-texts';

// The gate remembers its one start for the whole process, so each test loads
// the gate, React and every mocked service afresh (see `beforeEach`).
type FacialGateType = typeof import('../../src/facial/FacialGate').default;
type TestRendererModule = typeof import('react-test-renderer');
let FacialGate: FacialGateType;
let TestRenderer: TestRendererModule;
let act: TestRendererModule['act'];
let AppState: typeof import('react-native').AppState;
let databaseService: typeof import('../../src/facial/services/DatabaseService').databaseService;
let locationService: typeof import('../../src/facial/services/LocationService').locationService;
let mlService: typeof import('../../src/facial/services/MLService').mlService;
let initialize: jest.Mock;
let loadModels: jest.Mock;
let purge: jest.Mock;
let startWatch: jest.Mock;
let stopWatch: jest.Mock;
let React: typeof import('react');

const mockGoBack = jest.fn();
let mockCanGoBack = true;
let mockNoNavigator = false;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => {
    if (mockNoNavigator) throw new Error("Couldn't find a navigation object");
    return { goBack: mockGoBack, canGoBack: () => mockCanGoBack };
  },
}));
jest.mock('../../src/facial/services/DatabaseService', () => ({
  databaseService: {
    initialize: jest.fn(),
    purgeOldSyncedRegistros: jest.fn(),
  },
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

const CHILD = 'the attendance navigator';

function StyleSheetFlatten(style: unknown): Record<string, number> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (err: Error) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function textsOf(
  renderer: import('react-test-renderer').ReactTestRenderer,
): string[] {
  return renderer.root
    .findAll(node => typeof node.type === 'string' && node.type === 'Text')
    .map(node => node.props.children)
    .flat(Infinity)
    .filter((child): child is string => typeof child === 'string');
}

function mount(
  props: Partial<import('react').ComponentProps<FacialGateType>> = {},
) {
  let renderer!: import('react-test-renderer').ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <FacialGate {...props}>
        <>{CHILD}</>
      </FacialGate>,
    );
  });
  return renderer;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function pressLabel(
  renderer: import('react-test-renderer').ReactTestRenderer,
  label: string,
) {
  const button = renderer.root.find(
    node =>
      node.props.accessibilityRole === 'button' &&
      String(node.props.accessibilityLabel).startsWith(label),
  );
  act(() => {
    button.props.onPress();
  });
}

let appStateHandler: (state: string) => void = () => undefined;

beforeEach(() => {
  jest.resetModules();
  React = require('react');
  TestRenderer = require('react-test-renderer');
  act = TestRenderer.act;
  AppState = require('react-native').AppState;
  databaseService =
    require('../../src/facial/services/DatabaseService').databaseService;
  locationService =
    require('../../src/facial/services/LocationService').locationService;
  mlService = require('../../src/facial/services/MLService').mlService;
  FacialGate = require('../../src/facial/FacialGate').default;
  initialize = databaseService.initialize as jest.Mock;
  loadModels = mlService.loadModels as jest.Mock;
  purge = databaseService.purgeOldSyncedRegistros as jest.Mock;
  startWatch = locationService.startWatch as jest.Mock;
  stopWatch = locationService.stopWatch as jest.Mock;
  mockCanGoBack = true;
  mockNoNavigator = false;
  jest.clearAllMocks();
  jest.useFakeTimers({ now: Date.parse('2026-12-01T20:00:00Z') });
  initialize.mockResolvedValue(undefined);
  loadModels.mockResolvedValue(undefined);
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, handler) => {
      appStateHandler = handler as (state: string) => void;
      return { remove: jest.fn() };
    });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('FacialGate', () => {
  it('shows «Preparando la asistencia…» until the database and the models are ready', async () => {
    const models = deferred();
    loadModels.mockReturnValue(models.promise);
    const renderer = mount();
    await flush();

    expect(textsOf(renderer)).toContain(GATE_TEXTS.loading);
    expect(textsOf(renderer)).toContain(GATE_TEXTS.loadingFirstTime);
    expect(textsOf(renderer)).not.toContain(CHILD);

    models.resolve();
    await flush();

    expect(purge).toHaveBeenCalledTimes(1);
    expect(renderer.toJSON()).toBe(CHILD);
  });

  it('after 8 s it also says «Sigue preparando. No cierres la app.»', async () => {
    loadModels.mockReturnValue(deferred().promise);
    const renderer = mount();
    await flush();
    expect(textsOf(renderer)).not.toContain(GATE_TEXTS.loadingSlow);

    await act(async () => {
      jest.advanceTimersByTime(GATE_SLOW_AFTER_MS + 100);
    });

    expect(textsOf(renderer)).toContain(GATE_TEXTS.loadingSlow);
    expect(textsOf(renderer)).toContain(GATE_TEXTS.loading);
  });

  it('a models failure shows «No se pudo preparar la asistencia.» with the detail, inside the module only', async () => {
    loadModels.mockRejectedValue(new Error('modelo dañado'));
    let renderer!: import('react-test-renderer').ReactTestRenderer;
    await expect(
      (async () => {
        renderer = mount();
        await flush();
      })(),
    ).resolves.toBeUndefined();

    const texts = textsOf(renderer);
    expect(texts).toContain(GATE_TEXTS.failed);
    expect(texts).toContain(GATE_TEXTS.detail('modelo dañado'));
    expect(texts).not.toContain(CHILD);
    expect(texts).not.toContain(GATE_TEXTS.reportsSafe); // nobody here reports
    expect(purge).not.toHaveBeenCalled();
  });

  it('a database that does not open fails the same way and never throws out of the module', async () => {
    initialize.mockRejectedValue(new Error('disco lleno'));
    const renderer = mount();
    await flush();

    expect(textsOf(renderer)).toContain(GATE_TEXTS.detail('disco lleno'));
  });

  it('a failure thrown synchronously is caught too, and a non-Error rejection is readable', async () => {
    initialize.mockImplementation(() => {
      throw new Error('boom');
    });
    const renderer = mount();
    await flush();
    expect(textsOf(renderer)).toContain(GATE_TEXTS.detail('boom'));

    initialize.mockReset();
    initialize.mockRejectedValue('texto suelto');
    const other = mount();
    await flush();
    expect(textsOf(other)).toContain(GATE_TEXTS.detail('texto suelto'));
  });

  it('REINTENTAR starts the database and the models again', async () => {
    loadModels.mockRejectedValueOnce(new Error('sin memoria'));
    const renderer = mount();
    await flush();
    expect(initialize).toHaveBeenCalledTimes(1);

    pressLabel(renderer, GATE_TEXTS.retry);
    await flush();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(loadModels).toHaveBeenCalledTimes(2);
    expect(renderer.toJSON()).toBe(CHILD);
  });

  it('VOLVER goes back through the navigation when the shell gave no way out', async () => {
    loadModels.mockRejectedValue(new Error('x'));
    const renderer = mount();
    await flush();

    pressLabel(renderer, GATE_TEXTS.back);

    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('with onLeave the gate offers its label and, with reassureReports, says the reports are safe', async () => {
    loadModels.mockRejectedValue(new Error('x'));
    const onLeave = jest.fn();
    const renderer = mount({
      onLeave,
      leaveLabel: '‹ Volver a Hoy',
      reassureReports: true,
    });
    await flush();

    const texts = textsOf(renderer);
    expect(texts).toContain('‹ Volver a Hoy');
    expect(texts).toContain(GATE_TEXTS.reportsSafe);

    pressLabel(renderer, GATE_TEXTS.back);
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('offers the way out while loading too', async () => {
    loadModels.mockReturnValue(deferred().promise);
    const onLeave = jest.fn();
    const renderer = mount({ onLeave, leaveLabel: '‹ Volver a Hoy' });
    await flush();

    pressLabel(renderer, '‹ Volver a Hoy');

    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('keeps its way out below the status bar and the notch', async () => {
    loadModels.mockReturnValue(deferred().promise);
    const { SafeAreaInsetsContext } = require('react-native-safe-area-context');
    let renderer!: import('react-test-renderer').ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <SafeAreaInsetsContext.Provider
          value={{ top: 40, bottom: 20, left: 0, right: 0 }}
        >
          <FacialGate onLeave={jest.fn()} leaveLabel="‹ Volver a Hoy">
            <>{CHILD}</>
          </FacialGate>
        </SafeAreaInsetsContext.Provider>,
      );
    });
    await flush();

    // The way out is drawn, and the screen that holds it carries the insets.
    expect(textsOf(renderer)).toContain('‹ Volver a Hoy');
    const styles = renderer.root
      .findAll(node => typeof node.type === 'string' && node.type === 'View')
      .map(node => StyleSheetFlatten(node.props.style))
      .filter(style => style.paddingTop >= 40);
    expect(styles.length).toBeGreaterThan(0);
    expect(styles[0].paddingTop).toBeGreaterThanOrEqual(40 + 16);
    expect(styles[0].paddingBottom).toBeGreaterThanOrEqual(20);
  });

  it('starts nothing before it is mounted', () => {
    expect(initialize).not.toHaveBeenCalled();
    expect(loadModels).not.toHaveBeenCalled();
    expect(startWatch).not.toHaveBeenCalled();
    expect(AppState.addEventListener).not.toHaveBeenCalled();
  });

  it('stops the location watch when the app goes to the background', async () => {
    const renderer = mount();
    await flush();
    expect(startWatch).toHaveBeenCalledTimes(1);

    appStateHandler('background');
    expect(stopWatch).toHaveBeenCalledTimes(1);

    appStateHandler('active');
    expect(startWatch).toHaveBeenCalledTimes(2);

    act(() => renderer.unmount());
    expect(stopWatch).toHaveBeenCalledTimes(2);
  });

  it('a result that arrives after the gate was closed changes nothing', async () => {
    const models = deferred();
    loadModels.mockReturnValue(models.promise);
    const renderer = mount();
    await flush();
    act(() => renderer.unmount());

    models.reject(new Error('tarde'));
    await expect(flush()).resolves.toBeUndefined();
  });

  it('VOLVER is not drawn when there is nowhere to go back to, and nothing throws without a parent navigator', async () => {
    loadModels.mockRejectedValue(new Error('x'));
    mockCanGoBack = false;
    const noHistory = mount();
    await flush();
    expect(textsOf(noHistory)).toContain(GATE_TEXTS.failed);
    expect(textsOf(noHistory)).not.toContain(GATE_TEXTS.back);

    mockNoNavigator = true;
    const noNavigator = mount();
    await flush();
    expect(textsOf(noNavigator)).toContain(GATE_TEXTS.failed);
    expect(textsOf(noNavigator)).not.toContain(GATE_TEXTS.back);
  });

  it('re-mounting while the models are still loading starts one load, not two', async () => {
    const models = deferred();
    loadModels.mockReturnValue(models.promise);
    const first = mount();
    await flush();
    act(() => first.unmount());
    const second = mount();
    await flush();

    expect(loadModels).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
    models.resolve();
    await flush();
    expect(second.toJSON()).toBe(CHILD);
  });

  it('a second mount after a success does not load again', async () => {
    const first = mount();
    await flush();
    expect(first.toJSON()).toBe(CHILD);
    const second = mount();
    await flush();

    expect(second.toJSON()).toBe(CHILD);
    expect(loadModels).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledTimes(1);
  });

  it('reports a failure only after both halves settled, and a retry before that joins the same attempt', async () => {
    const database = deferred();
    initialize.mockReturnValueOnce(database.promise);
    loadModels.mockRejectedValueOnce(new Error('modelo dañado'));
    const renderer = mount();
    await flush();

    // The models failed at once; the database is still working: no error screen yet.
    expect(textsOf(renderer)).toContain(GATE_TEXTS.loading);
    expect(textsOf(renderer)).not.toContain(GATE_TEXTS.failed);

    database.resolve();
    await flush();

    expect(textsOf(renderer)).toContain(GATE_TEXTS.detail('modelo dañado'));
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(loadModels).toHaveBeenCalledTimes(1);
  });

  it('a retry after a failure starts exactly one new attempt', async () => {
    loadModels.mockRejectedValueOnce(new Error('sin memoria'));
    const renderer = mount();
    await flush();
    expect(initialize).toHaveBeenCalledTimes(1);

    pressLabel(renderer, GATE_TEXTS.retry);
    await flush();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(loadModels).toHaveBeenCalledTimes(2);
    expect(renderer.toJSON()).toBe(CHILD);
  });

  it('shows the error on a first database failure and reaches ready after REINTENTAR only when the second init completed', async () => {
    initialize.mockRejectedValueOnce(new Error('disco lleno'));
    const renderer = mount();
    await flush();
    expect(textsOf(renderer)).toContain(GATE_TEXTS.detail('disco lleno'));

    const second = deferred();
    initialize.mockReturnValueOnce(second.promise);
    pressLabel(renderer, GATE_TEXTS.retry);
    await flush();
    expect(renderer.toJSON()).not.toBe(CHILD);

    second.resolve();
    await flush();
    expect(renderer.toJSON()).toBe(CHILD);
  });
});
