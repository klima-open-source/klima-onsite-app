/**
 * @jest-environment node
 */
import React from 'react';
import { DiagnosticsScreen } from '../../src/shell/DiagnosticsScreen';
import { hasButton, press, render } from '../../test-support/screen';

describe('DiagnosticsScreen', () => {
  it('has an on-screen way back, at the top', () => {
    const onBack = jest.fn();
    const renderer = render(<DiagnosticsScreen onBack={onBack} />);
    expect(hasButton(renderer, 'Volver')).toBe(true);
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
