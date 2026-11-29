import { describe, expect, test } from 'bun:test';
import { cn } from './cn';

describe('cn (canonical class merger)', () => {
  test('joins strings and ignores falsy branches', () => {
    expect(cn('h-8 text-sm', undefined, false, 'px-2')).toBe('h-8 text-sm px-2');
  });
  test('handles isDark pattern', () => {
    expect(cn('ep-root docx-editor', false && 'dark', 'custom')).toBe('ep-root docx-editor custom');
    expect(cn('ep-root docx-editor', true && 'dark', undefined)).toBe('ep-root docx-editor dark');
  });
  test('flattens arrays and conditional objects', () => {
    expect(cn(['a', ['b', false]], { c: true, d: false })).toBe('a b c');
  });
  test('passes through single string output', () => {
    expect(cn('inline-flex items-center rounded-md')).toBe('inline-flex items-center rounded-md');
  });
});
