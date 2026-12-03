/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { StyleSheet } from 'react-native';
import { EntryFailure } from '../../../src/onsite/auth/entry-failure';
import {
  EMPTY_ENTRY_FORM,
  EntryStage,
} from '../../../src/onsite/account/entry-form';
import type { EntryController } from '../../../src/onsite/account/use-cedula-entry';
import {
  FirstTimeView,
  LoginView,
} from '../../../src/onsite/account/EntryView';
import { NoProjectScreen } from '../../../src/onsite/home/NoProjectScreen';
import { EntryScreen } from '../../../src/shell/EntryScreen';
import { MAX_FONT_SCALE } from '../../../src/ui/tokens';
import { render } from '../../../test-support/screen';
import type { ReactTestInstance } from 'react-test-renderer';

const root = path.resolve(__dirname, '..', '..', '..');
const MIN_TARGET = 48;

function controller(patch: Partial<EntryController> = {}): EntryController {
  return {
    stage: EntryStage.FORM,
    profile: {
      personaId: 7,
      name: 'Juan Pérez',
      cedulaLast4: '7890',
      markedToday: true,
    },
    cedulaEditable: false,
    consentNeeded: true,
    consent: { version: '2026-12-03', text: 'Texto.' },
    form: EMPTY_ENTRY_FORM,
    problems: {},
    notice: null,
    busy: false,
    waiting: false,
    resetRequired: false,
    setCedula: jest.fn(),
    setKey: jest.fn(),
    setPin: jest.fn(),
    setPinRepeat: jest.fn(),
    setConsent: jest.fn(),
    submit: jest.fn(async () => undefined),
    reload: jest.fn(),
    ...patch,
  };
}

const none = jest.fn();
const handlers = {
  onBack: none,
  onOpenAttendance: none,
  onOffice: none,
};

const SCREENS: ReadonlyArray<[string, () => React.ReactElement]> = [
  [
    'login',
    () => (
      <LoginView
        controller={controller()}
        ended={null}
        onFirstTime={none}
        {...handlers}
      />
    ),
  ],
  [
    'login, this phone locked',
    () => (
      <LoginView
        controller={controller({
          waiting: true,
          notice: { failure: EntryFailure.LOCKED, minutes: 15 },
        })}
        ended={null}
        onFirstTime={none}
        {...handlers}
      />
    ),
  ],
  [
    'first time',
    () => <FirstTimeView controller={controller()} {...handlers} />,
  ],
  [
    'first time, closed access',
    () => (
      <FirstTimeView
        controller={controller({
          resetRequired: true,
          notice: { failure: EntryFailure.RESET_REQUIRED, minutes: null },
        })}
        {...handlers}
      />
    ),
  ],
  [
    'no project',
    () => (
      <NoProjectScreen
        onAskAgain={async () => undefined}
        onMarkAttendance={none}
      />
    ),
  ],
  [
    'Inicio with the invitation',
    () => (
      <EntryScreen
        onAttendance={none}
        onAccount={none}
        onOffice={none}
        invite={{ onActivate: none, onDismiss: none }}
      />
    ),
  ],
];

const flat = (node: ReactTestInstance) =>
  StyleSheet.flatten(
    typeof node.props.style === 'function'
      ? node.props.style({ pressed: false })
      : node.props.style,
  ) ?? {};

describe.each(SCREENS)('the access screen «%s»', (_name, make) => {
  it('every control is at least 48 dp tall: buttons, fields', () => {
    const r = render(make());
    const controls = r.root.findAll(
      n =>
        (n.props.accessibilityRole === 'button' &&
          typeof n.props.onPress === 'function' &&
          typeof n.type !== 'string') ||
        (typeof n.props.onChangeText === 'function' && n.props.keyboardType),
    );
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      const { minHeight, height } = flat(control);
      expect([
        String(control.props.accessibilityLabel),
        Math.max(Number(minHeight ?? 0), Number(height ?? 0)) >= MIN_TARGET,
      ]).toEqual([String(control.props.accessibilityLabel), true]);
    }
  });

  it('every text grows with the system font up to a limit above 130 %, and none has a fixed height that would clip it', () => {
    const r = render(make());
    expect(MAX_FONT_SCALE).toBeGreaterThanOrEqual(1.3);
    const texts = r.root.findAll(
      n =>
        n.props.allowFontScaling === true &&
        n.props.maxFontSizeMultiplier !== undefined,
    );
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text.props.maxFontSizeMultiplier).toBeGreaterThanOrEqual(1.3);
      const { height, maxHeight } = flat(text);
      expect(height).toBeUndefined();
      expect(maxHeight).toBeUndefined();
    }
  });
});

describe('colours and spacing come from the tokens', () => {
  const files = [
    'src/onsite/account/EntryView.tsx',
    'src/onsite/account/EntryFields.tsx',
    'src/onsite/account/ChangePinSheet.tsx',
    'src/onsite/account/DeviceSignOutSheet.tsx',
    'src/onsite/account/LockedView.tsx',
    'src/onsite/home/NoProjectScreen.tsx',
    'src/shell/EntryScreen.tsx',
    'src/ui/MenuRow.tsx',
  ];
  it.each(files)('%s has no colour literal of its own', file => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/\brgba?\(/);
  });
});
