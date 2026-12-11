import { describe, expect, it } from 'vitest';
import { testHooksEnabled } from './test-hooks';

describe('test hook access', () => {
  it('keeps query parameters inert in a production web build', () => {
    expect(testHooksEnabled(false, false, '?test&top=1&bar=9')).toBe(false);
    expect(testHooksEnabled(false, false, '?test')).toBe(false);
  });

  it('permits explicit development and trusted Electron smoke runs', () => {
    expect(testHooksEnabled(true, false, '?test&seed=42')).toBe(true);
    expect(testHooksEnabled(false, true, '?test&seed=42')).toBe(true);
  });
});
