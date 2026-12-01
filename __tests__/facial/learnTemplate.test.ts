import {
  shouldLearnTemplate,
  LEARN_WINDOW_DAYS,
  LEARN_THRESHOLD,
  LEARN_NOVELTY_MAX,
  LEARN_MAX_TEMPLATES,
} from '../../src/facial/utils/cosineSimilarity';

// Fixed clock + a registration timestamp 1 day before it.
const NOW = Date.parse('2026-06-25T12:00:00Z');
const REG_RECENT = '2026-06-24 12:00:00';                 // 1 day old → inside window
const REG_OLD = '2026-06-01 12:00:00';                    // 24 days old → outside 14d window

function base(overrides: Partial<Parameters<typeof shouldLearnTemplate>[0]> = {}) {
  return {
    sim: 0.75,            // a normal successful check-in, well inside [floor, novelty)
    personaCreatedAt: REG_RECENT,
    nowMs: NOW,
    templateCount: 6,     // 6 enrollment anchors, room to grow
    maxSimToExisting: 0.75,
    ...overrides,
  };
}

describe('shouldLearnTemplate', () => {
  it('learns a confident, novel, in-window frame under the cap', () => {
    expect(shouldLearnTemplate(base())).toBe(true);
  });

  it('learns at exactly the match floor (any successful check-in)', () => {
    expect(shouldLearnTemplate(base({ sim: LEARN_THRESHOLD, maxSimToExisting: LEARN_THRESHOLD }))).toBe(true);
  });

  it('rejects a frame below the match floor', () => {
    expect(shouldLearnTemplate(base({ sim: LEARN_THRESHOLD - 0.01 }))).toBe(false);
  });

  it('rejects a near-duplicate frame (no info gain)', () => {
    expect(shouldLearnTemplate(base({ maxSimToExisting: LEARN_NOVELTY_MAX }))).toBe(false);
    expect(shouldLearnTemplate(base({ maxSimToExisting: LEARN_NOVELTY_MAX + 0.01 }))).toBe(false);
  });

  it('rejects once the gallery hits the cap', () => {
    expect(shouldLearnTemplate(base({ templateCount: LEARN_MAX_TEMPLATES }))).toBe(false);
    expect(shouldLearnTemplate(base({ templateCount: LEARN_MAX_TEMPLATES - 1 }))).toBe(true);
  });

  it('rejects after the onboarding window closes', () => {
    expect(shouldLearnTemplate(base({ personaCreatedAt: REG_OLD }))).toBe(false);
  });

  it('learns on the last day of the window but not after', () => {
    const justInside = NOW - (LEARN_WINDOW_DAYS * 86_400_000) + 1000;
    const justOutside = NOW - (LEARN_WINDOW_DAYS * 86_400_000) - 1000;
    const iso = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
    expect(shouldLearnTemplate(base({ personaCreatedAt: iso(justInside) }))).toBe(true);
    expect(shouldLearnTemplate(base({ personaCreatedAt: iso(justOutside) }))).toBe(false);
  });

  it('rejects an unparseable timestamp', () => {
    expect(shouldLearnTemplate(base({ personaCreatedAt: 'not-a-date' }))).toBe(false);
  });

  it('rejects a future registration date (clock skew)', () => {
    expect(shouldLearnTemplate(base({ personaCreatedAt: '2026-12-31 00:00:00' }))).toBe(false);
  });
});
