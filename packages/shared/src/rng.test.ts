import { describe, expect, it } from 'vitest';
import { SeededRng, hashSeed } from './rng';

describe('SeededRng', () => {
  it('produces an identical sequence for the same numeric seed', () => {
    const a = new SeededRng(42);
    const b = new SeededRng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces an identical sequence for the same string seed', () => {
    const a = new SeededRng('scenario-2-seed');
    const b = new SeededRng('scenario-2-seed');
    expect(a.nextInt(1000)).toBe(b.nextInt(1000));
  });

  it('different seeds produce different sequences', () => {
    const a = new SeededRng(1);
    const b = new SeededRng(2);
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('nextInt stays within [0, maxExclusive)', () => {
    const rng = new SeededRng(7);
    for (let i = 0; i < 500; i++) {
      const value = rng.nextInt(10);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(10);
    }
  });

  it('shuffle is deterministic for a given seed and preserves all elements', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffledA = new SeededRng('shuffle-seed').shuffle(input);
    const shuffledB = new SeededRng('shuffle-seed').shuffle(input);
    expect(shuffledA).toEqual(shuffledB);
    expect([...shuffledA].sort()).toEqual([...input].sort());
  });

  it('shuffle does not mutate the input array', () => {
    const input = [1, 2, 3, 4, 5];
    const original = [...input];
    new SeededRng(1).shuffle(input);
    expect(input).toEqual(original);
  });
});

describe('hashSeed', () => {
  it('is deterministic for the same string', () => {
    expect(hashSeed('abc')).toBe(hashSeed('abc'));
  });

  it('differs for different strings (in general)', () => {
    expect(hashSeed('abc')).not.toBe(hashSeed('xyz'));
  });
});
