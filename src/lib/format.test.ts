import { describe, expect, it } from 'vitest';
import { formatMoney, formatTime12, isValidPhone, normalizePhone, phoneToE164 } from './format';

describe('formatTime12', () => {
  it('converts 24h to 12h with Arabic suffix', () => {
    expect(formatTime12('21:00:00')).toBe('9:00 م');
    expect(formatTime12('07:30:00')).toBe('7:30 ص');
    expect(formatTime12('00:15')).toBe('12:15 ص');
    expect(formatTime12('12:00')).toBe('12:00 م');
  });
  it('returns empty string for invalid input', () => {
    expect(formatTime12('')).toBe('');
    expect(formatTime12(null)).toBe('');
    expect(formatTime12('25:00')).toBe('');
  });
});

describe('formatMoney', () => {
  it('formats Syrian Pound only', () => {
    expect(formatMoney(15000)).toBe('15,000 ل.س');
    expect(formatMoney(500)).toBe('500 ل.س');
  });
});

describe('phone helpers', () => {
  it('normalizes common formats to the local format', () => {
    expect(normalizePhone('0991517366')).toBe('0991517366');
    expect(normalizePhone('+963991517366')).toBe('0991517366');
    expect(normalizePhone('00963991517366')).toBe('0991517366');
    expect(normalizePhone('0099 1517 366')).toBe('991517366');
  });
  it('accepts Arabic-Indic digits', () => {
    expect(normalizePhone('٠٩٩١٥١٧٣٦٦')).toBe('0991517366');
  });
  it('validates and builds E.164', () => {
    expect(isValidPhone('0991517366')).toBe(true);
    expect(isValidPhone('123')).toBe(false);
    expect(phoneToE164('0991517366')).toBe('+963991517366');
  });
});
