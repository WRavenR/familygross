import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount, pluralRu } from '../../src/renderer/format';

const FORMS: [string, string, string] = ['запись', 'записи', 'записей'];

describe('формат сумм', () => {
  it('разделитель тысяч и копейки', () => {
    expect(formatAmount(108829).replace(/\s|\u00A0|\u202F/g, ' ')).toBe('108 829');
    expect(formatAmount(123000).replace(/\s|\u00A0|\u202F/g, ' ')).toBe('123 000');
    expect(formatAmount(89550.5)).toContain('89');
    expect(formatAmount(0)).toBe('0');
  });

  it('пробелы разных видов и запятая как десятичный разделитель', () => {
    expect(parseAmount('108829')).toBe(108829);
    expect(parseAmount('108\u00A0829')).toBe(108829);
    expect(parseAmount('108\u202F829')).toBe(108829);
    expect(parseAmount('1 000,50')).toBe(1000.5);
    expect(parseAmount('100.')).toBe(100);
  });

  it('пустое и мусор не превращаются в число', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('   ')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1e5x')).toBeNull();
  });
});

describe('русские множественные формы', () => {
  it('1/2/4/5/11/14/21/114', () => {
    expect(pluralRu(1, FORMS)).toBe('запись');
    expect(pluralRu(2, FORMS)).toBe('записи');
    expect(pluralRu(4, FORMS)).toBe('записи');
    expect(pluralRu(5, FORMS)).toBe('записей');
    expect(pluralRu(11, FORMS)).toBe('записей');
    expect(pluralRu(14, FORMS)).toBe('записей');
    expect(pluralRu(21, FORMS)).toBe('запись');
    expect(pluralRu(24, FORMS)).toBe('записи');
    expect(pluralRu(114, FORMS)).toBe('записей');
    expect(pluralRu(0, FORMS)).toBe('записей');
  });
});
