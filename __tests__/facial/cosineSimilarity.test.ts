import {
  averageEmbeddings,
  dotProduct,
  normalizeVector,
} from '../../src/facial/utils/cosineSimilarity';

describe('averageEmbeddings', () => {
  it('weighs each embedding equally regardless of magnitude', () => {
    // Same directions, wildly different magnitudes. If inputs are not
    // unit-normalized before averaging, the large vector dominates.
    const small = new Float32Array([1, 0]);
    const large = new Float32Array([0, 10]);

    const avg = averageEmbeddings([small, large]);

    // Equal weighting → direction [0.5, 0.5] → unit vector [√2/2, √2/2]
    expect(avg[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(avg[1]).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('returns a unit-length vector', () => {
    const avg = averageEmbeddings([
      new Float32Array([3, 4]),
      new Float32Array([6, 8]),
    ]);
    const norm = Math.sqrt(avg[0] * avg[0] + avg[1] * avg[1]);
    expect(norm).toBeCloseTo(1, 5);
  });

  it('returns the same direction for a single embedding', () => {
    const avg = averageEmbeddings([new Float32Array([0, 5])]);
    expect(avg[0]).toBeCloseTo(0, 5);
    expect(avg[1]).toBeCloseTo(1, 5);
  });

  it('throws on empty input', () => {
    expect(() => averageEmbeddings([])).toThrow();
  });
});

describe('normalizeVector / dotProduct', () => {
  it('cosine of identical directions is 1', () => {
    const a = normalizeVector(new Float32Array([2, 2]));
    const b = normalizeVector(new Float32Array([4, 4]));
    expect(dotProduct(a, b)).toBeCloseTo(1, 5);
  });
});
