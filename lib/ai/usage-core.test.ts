import { describe, it, expect } from 'vitest';
import { aiDailyLimit, aiLimitMessage, DEFAULT_AI_DAILY_LIMIT } from './usage-core';

describe('AI daily allowance', () => {
  it('defaults when unset or unreadable, and turns off at 0', () => {
    expect(aiDailyLimit(undefined)).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit('')).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit('lots')).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit('2.5')).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit('120')).toBe(120);
    expect(aiDailyLimit('0')).toBeNull();
    expect(aiDailyLimit(' off ')).toBeNull();
  });
  it('says what happened and who can change it', () => {
    expect(aiLimitMessage(1500)).toMatch(/1,500 AI requests.*AI_DAILY_LIMIT/);
  });
});
