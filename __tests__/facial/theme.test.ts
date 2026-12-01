import { Colors, Shadows, Spacing, Radii } from '../../src/facial/constants/theme';

test('Colors has required keys', () => {
  expect(Colors.background).toBe('#F9FAFB');
  expect(Colors.primary).toBe('#152644');
  expect(Colors.paper).toBe('#FFFFFF');
  expect(Colors.success).toBe('#10B981');
  expect(Colors.error).toBe('#EF4444');
  expect(Colors.warning).toBe('#F59E0B');
});

test('Spacing values are correct', () => {
  expect(Spacing.xs).toBe(4);
  expect(Spacing.sm).toBe(8);
  expect(Spacing.md).toBe(16);
  expect(Spacing.lg).toBe(24);
  expect(Spacing.xl).toBe(32);
  expect(Spacing.xxl).toBe(48);
});

test('Radii.full is 9999', () => {
  expect(Radii.full).toBe(9999);
});
