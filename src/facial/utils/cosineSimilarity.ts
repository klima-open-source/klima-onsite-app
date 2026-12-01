export const EMBEDDING_QUANT_SCALE = 127;
export const RECOGNITION_THRESHOLD = 0.60;
// Login (verify mode) is single-shot — no multi-frame scan loop to retry through —
// so it gets a looser threshold than check-in/out. TEST: 0.50, watch false accepts.
export const LOGIN_THRESHOLD = 0.50;
export const RECOGNITION_MARGIN = 0.12;
export const LIVENESS_THRESHOLD = 0.65;
export const STABLE_DETECTION_MS = 1500;

// --- Window-only template learning ---------------------------------------
// After a successful, identity-guarded check-in we add that query embedding to
// the person's gallery (max-over-templates matching already picks the best), so
// the gallery grows to cover their real camera / lighting / poses. Bounded to a
// short post-registration window → it captures onboarding variation then freezes,
// so there is no indefinite poisoning chain (unlike open-ended adaptive learning).
// The identity guard at check-in (scanned face == logged-in user) + liveness are
// the real anti-poison protection; the threshold only gates frame quality.
export const LEARN_WINDOW_DAYS = 14;          // learn only this many days after register
export const LEARN_THRESHOLD = RECOGNITION_THRESHOLD; // any successful check-in (>=0.60)
export const LEARN_NOVELTY_MAX = 0.95;        // skip near-duplicate frames (no info gain)
export const LEARN_MAX_TEMPLATES = 20;        // hard cap per person (anchors included), no eviction

// Pure decision: should this check-in frame be learned as a new template?
// All I/O (DB reads, clock) is supplied by the caller so this stays unit-testable.
export function shouldLearnTemplate(params: {
  sim: number;                 // this frame's max similarity to the existing gallery
  personaCreatedAt: string;    // sqlite "YYYY-MM-DD HH:MM:SS" (UTC) registration time
  nowMs: number;               // Date.now()
  templateCount: number;       // current persona_embeddings rows for this person
  maxSimToExisting: number;    // == sim here; kept explicit for the novelty gate
}): boolean {
  const { sim, personaCreatedAt, nowMs, templateCount, maxSimToExisting } = params;
  if (sim < LEARN_THRESHOLD) return false;                 // below match floor — not a real check-in
  if (templateCount >= LEARN_MAX_TEMPLATES) return false;  // gallery full
  if (maxSimToExisting >= LEARN_NOVELTY_MAX) return false; // too similar to what we already have
  const createdMs = Date.parse(personaCreatedAt.replace(' ', 'T') + 'Z');
  if (Number.isNaN(createdMs)) return false;               // unparseable timestamp — don't learn
  const ageDays = (nowMs - createdMs) / 86_400_000;
  if (ageDays < 0 || ageDays > LEARN_WINDOW_DAYS) return false; // outside the onboarding window
  return true;
}

// Both vectors should be unit-normalized before calling
export function dotProduct(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i] * b[i];
  }
  return sum;
}

export function normalizeVector(v: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm);
  const result = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) {
    result[i] = norm > 0 ? v[i] / norm : 0;
  }
  return result;
}

export function averageEmbeddings(embeddings: Float32Array[]): Float32Array {
  if (embeddings.length === 0) throw new Error('No embeddings to average');
  const len = embeddings[0].length;
  const avg = new Float32Array(len);
  for (const emb of embeddings) {
    // Unit-normalize each embedding so every pose weighs equally in the
    // centroid — raw ArcFace output norms vary per image and would otherwise
    // let one high-magnitude capture dominate the average.
    const unit = normalizeVector(emb);
    for (let i = 0; i < len; i++) avg[i] += unit[i];
  }
  for (let i = 0; i < len; i++) avg[i] /= embeddings.length;
  return normalizeVector(avg);
}
