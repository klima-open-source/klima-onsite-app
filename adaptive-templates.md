# Adaptive Templates — Design Note (PROPOSED, not implemented)

**Status:** proposed — decision pending (2026-06-23). Do NOT implement until approved.

## Problem

Recognition similarity drops for some users over days/weeks. The stored embedding
is **frozen at enrollment** and never changes, so the degradation is entirely
**query-side**: the person drifts (beard, haircut, weight, tan/sunburn — outdoor
construction), conditions change (lighting, sun angle, dust, cap-brim shadow), or
the phone's front camera degrades (scratches, grease). The gap between the live
query and the frozen template grows until it falls below threshold.

Observed mostly on **Android** so far — likely because (a) Android is the actual
field-worker population doing daily outdoor check-ins (Apple users are few / indoor
/ may just not report), and (b) Android cameras vary wildly and apply aggressive
OEM post-processing (Samsung/Xiaomi "beautify", HDR, white-balance swings) that
warps face geometry run-to-run; iPhone's pipeline is consistent.

## Idea

Stop freezing the gallery at enrollment. After a **strong** check-in, add that
query embedding to the person's template set. Matching is already
**max-over-templates** (`matchQueryEmbedding` in `MLService`), so the gallery
becomes a rolling window of the person's *current* appearance on *their actual
camera* → every future query has a near neighbour → score stays high. It chases
the drift instead of falling behind it.

## Flow (reuses existing pieces)

Already present: `persona_embeddings` table (multi-template) + `matchQueryEmbedding`
(max over templates) + identity guard at check-in (scanned face must equal the
logged-in user). The only new step is on a successful check-in:

```
check-in match succeeds
  → identity guard passed (scanned == logged-in user)      [exists]
  → similarity HIGH (≥ ADAPT_THRESHOLD, not just ≥ 0.60)
  → embedding NEW enough vs existing templates (novelty)
  → rate limit OK (≤ 1 new/day/person)
  → insertPersonaTemplate(personaId, queryEmbedding)        ← new
  → evict if over MAX_TEMPLATES (adaptive only, never anchors)
```

## Safeguards (the dangerous part — adapting the wrong face poisons identity)

1. **High-confidence only** — adapt at sim ≥ ~0.80, well above the 0.60 match floor.
2. **Identity guard + margin** — reuse both (already required at check-in).
3. **Novelty filter** — only add if max-sim to existing gallery < ~0.95, else it
   bloats with near-duplicate frontal frames and gains nothing.
4. **Cap + evict** — keep ~20 templates/person; when full, drop the oldest
   *adaptive* one.
5. **Anchor protection** — NEVER evict the original 6 enrollment templates. They
   are the trust root; a slow poisoning chain still can't erase the real identity.
6. **Rate limit** — ≤ ~1 new template/day/person, so one bad session can't flood
   the gallery.

## Residual risk

If an impostor ever clears 0.80 + identity guard + margin, the system would
reinforce them. Low (those gates are strict and check-in binds to the logged-in
session) but non-zero. Enrollment anchors + the cap keep it recoverable.

## Proposed parameters

| Constant | Value | Meaning |
|---|---|---|
| `ADAPT_THRESHOLD` | ~0.80 | min sim to learn from a check-in |
| `ADAPT_NOVELTY_MAX` | ~0.95 | skip if too similar to existing templates |
| `MAX_TEMPLATES` | ~20 | gallery cap per person (excl. anchors) |
| adapt rate | ≤ 1/day/person | flood protection |

## Code touch points (when/if implemented)

- `persona_embeddings`: add `is_anchor INTEGER` (1 for the 6 enrollment poses,
  0 for adaptive) and rely on existing `created_at` for eviction/rate-limit. New
  DB migration (next is v12+).
- `MLService.matchQueryEmbedding`: already returns the matched persona + sim — no
  change needed for matching; add an `adaptIfEligible(personaId, queryEmbedding, sim)`.
- Check-in success path (`ReconocimientoFacialScreen` handleResult / runInference)
  or inside `matchQueryEmbedding` caller: call the adapt step after the identity
  guard passes.
- `DatabaseService`: `insertPersonaTemplate` (exists), plus
  `countAdaptiveTemplates`, `evictOldestAdaptiveTemplate`, `lastAdaptAt`.

## Why it's worth it

Targets the *original* complaint ("stops recognizing after several days") at the
source — drift — which no amount of model/TTA tuning fixes (those raise the peak,
not the longevity). Cheap at runtime (one insert). The entire cost is getting the
safeguards right.

## Decision log

- 2026-06-23: documented; user undecided on whether to implement. Current recognition
  sits ~88% after r50 + 3-point alignment + flip TTA + multi-template + multi-frame
  fusion + best-frame match + higher capture quality. Revisit after multi-person test.
