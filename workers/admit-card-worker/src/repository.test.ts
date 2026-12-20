import { describe, expect, it } from 'vitest';
import { completedCardStatus } from './repository';

describe('admit-card completion version ordering', () => {
  it('keeps a late v1 completion replaced when v2 already completed', () => {
    expect(completedCardStatus(2, null)).toBe('READY');
    expect(completedCardStatus(1, 2)).toBe('REPLACED');
    expect(completedCardStatus(1, 2)).toBe('REPLACED');
  });

  it('allows v1 to become ready only when no newer stored version exists', () => {
    expect(completedCardStatus(1, null)).toBe('READY');
    expect(completedCardStatus(1, 1)).toBe('READY');
  });
});
