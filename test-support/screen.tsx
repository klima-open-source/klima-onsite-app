import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import type { ReactTestInstance } from 'react-test-renderer';

/** A 360×760 phone with a status bar and a gesture bar: the size the field screens are checked at. */
export const PHONE = {
  frame: { x: 0, y: 0, width: 360, height: 760 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: TestRenderer.ReactTestRenderer[] = [];

// Whatever a test mounted is unmounted after it: timers of a screen (the restoring room's wait)
// must not outlive the suite.
afterEach(() => {
  act(() => {
    mounted.splice(0).forEach(renderer => {
      try {
        renderer.unmount();
      } catch {
        // Already unmounted by the test itself.
      }
    });
  });
});

export function render(
  node: React.ReactElement,
): TestRenderer.ReactTestRenderer {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <SafeAreaProvider initialMetrics={PHONE}>{node}</SafeAreaProvider>,
    );
  });
  mounted.push(renderer);
  return renderer;
}

export function rerender(
  renderer: TestRenderer.ReactTestRenderer,
  node: React.ReactElement,
): void {
  act(() => {
    renderer.update(
      <SafeAreaProvider initialMetrics={PHONE}>{node}</SafeAreaProvider>,
    );
  });
}

/** Every string a screen shows, in order. */
export function textsOf(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll(node => typeof node.type === 'string' && node.type === 'Text')
    .map(node => node.props.children)
    .flat(Infinity)
    .filter((child): child is string => typeof child === 'string');
}

/** The buttons of the screen: what a screen reader would announce, by accessibility label. */
export function buttonLabels(
  renderer: TestRenderer.ReactTestRenderer,
): string[] {
  return renderer.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    )
    .map(node => String(node.props.accessibilityLabel));
}

export function findButton(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): ReactTestInstance {
  const matches = renderer.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      String(node.props.accessibilityLabel).startsWith(label),
  );
  if (matches.length === 0) {
    throw new Error(`No button «${label}». Buttons: ${buttonLabels(renderer)}`);
  }
  return matches[0];
}

export function hasButton(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): boolean {
  return buttonLabels(renderer).some(text => text.startsWith(label));
}

export function press(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): void {
  const button = findButton(renderer, label);
  act(() => {
    button.props.onPress();
  });
}

export async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}
