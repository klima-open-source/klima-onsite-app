import { getDayStyle } from '../../src/facial/components/WeekStrip';
import { Colors } from '../../src/facial/constants/theme';

test('completed day → brandGreenLight bg', () => {
  const s = getDayStyle('completed', false);
  expect(s.bg).toBe(Colors.brandGreenLight);
  expect(s.text).toBe(Colors.brandGreen);
});

test('missing day → redAlertLight bg', () => {
  const s = getDayStyle('missing', false);
  expect(s.bg).toBe(Colors.redAlertLight);
  expect(s.text).toBe(Colors.redAlert);
});

test('today → brandNavy bg', () => {
  const s = getDayStyle('upcoming', true);
  expect(s.bg).toBe(Colors.brandNavy);
  expect(s.text).toBe(Colors.brandNavyText);
});

test('incomplete day → warningLight bg', () => {
  const s = getDayStyle('incomplete', false);
  expect(s.bg).toBe(Colors.warningLight);
  expect(s.text).toBe(Colors.warning);
});
