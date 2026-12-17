import { describe, it, expect } from 'vitest';
import { searchFactors } from './scope3-factor-search';

const f = (activity_key: string, label: string) => ({ id: activity_key, activity_key, label });
const lib = [
  f('331110', 'Iron and steel mills and ferroalloy manufacturing'),
  f('331210', 'Iron and steel pipe and tube manufacturing from purchased steel'),
  f('332312', 'Fabricated structural metal manufacturing'),
  f('524210', 'Insurance agencies and brokerages'),
  f('541330', 'Engineering services'),
];

describe('searchFactors', () => {
  it('finds by code prefix, exact code first', () => {
    expect(searchFactors(lib, '3311').map((x) => x.id)).toEqual(['331110']);
    expect(searchFactors(lib, '33').map((x) => x.id)).toEqual(['331110', '331210', '332312']);
    expect(searchFactors([...lib, f('3311', 'A summary code')], '3311')[0].id).toBe('3311');
  });

  it('needs every word, in any order', () => {
    expect(searchFactors(lib, 'steel mills').map((x) => x.id)).toEqual(['331110']);
    expect(searchFactors(lib, 'mills steel').map((x) => x.id)).toEqual(['331110']);
    expect(searchFactors(lib, 'steel').map((x) => x.id)).toEqual(['331110', '331210']);
    expect(searchFactors(lib, 'steel bananas')).toEqual([]);
  });

  it('ranks a label that starts with the word above one that only contains it', () => {
    expect(searchFactors(lib, 'engineering').map((x) => x.id)).toEqual(['541330']);
    expect(searchFactors([f('1', 'Services for engineering'), f('2', 'Engineering services')], 'engineering').map((x) => x.id)).toEqual(['2', '1']);
  });

  it('returns nothing for an empty query and respects the limit', () => {
    expect(searchFactors(lib, '  ')).toEqual([]);
    expect(searchFactors(lib, '3', 2)).toHaveLength(2);
  });
});
