import { describe, expect, it } from 'vitest';
import { columnCount, packColumns } from './Masonry';

describe('columnCount', () => {
  it('fits as many 18rem columns as the width allows', () => {
    expect(columnCount(500, 18, 0.5)).toBe(1);
    expect(columnCount(600, 18, 0.5)).toBe(2);
    expect(columnCount(1700, 18, 0.5)).toBe(5);
  });
});

describe('packColumns', () => {
  it('does not let one tall item squeeze everything into two columns', () => {
    const items = [13, 6, 1, 1, 2].map((weight, i) => ({ weight, i }));
    const cols = packColumns(items, 5);
    expect(cols.map((c) => c.map((x) => x.i))).toEqual([[0], [1], [2], [3], [4]]);
  });

  it('puts each item in the shortest column so far, in order', () => {
    const items = [5, 1, 1, 1, 3].map((weight, i) => ({ weight, i }));
    expect(packColumns(items, 2).map((c) => c.map((x) => x.i))).toEqual([[0], [1, 2, 3, 4]]);
  });
});
