import { describe, it, expect } from 'vitest';
import { pricedAtNationalAverage, isSubregionShape, US_NATIONAL_AVERAGE_BASIS } from './grid-core';

describe('grid-core', () => {
  it('recognises an entry priced at the US national average from its stored source', () => {
    expect(pricedAtNationalAverage(`eGRID2023 (${US_NATIONAL_AVERAGE_BASIS})`)).toBe(true);
    expect(pricedAtNationalAverage('eGRID2023 (ZIP 28202)')).toBe(false);
    expect(pricedAtNationalAverage('eGRID2023 (eGRID subregion SRTV)')).toBe(false);
    expect(pricedAtNationalAverage(null)).toBe(false);
  });

  it('knows the shape of a subregion code', () => {
    expect(isSubregionShape('SRVC')).toBe(true);
    expect(isSubregionShape('srvc')).toBe(false);
    expect(isSubregionShape('US')).toBe(false);
  });
});
