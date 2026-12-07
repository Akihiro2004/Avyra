// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseShortcuts, toggleShortcut } from './PlayerShortcuts';

describe('player shortcuts', () => {
  it('parses stored lists like the phone', () => {
    expect(parseShortcuts(null)).toEqual(['favorite']);
    expect(parseShortcuts('[]')).toEqual([]);
    expect(parseShortcuts('["share","bogus","share","download","favorite"]')).toEqual(['share', 'download']);
    expect(parseShortcuts('not json')).toEqual(['favorite']);
  });

  it('toggles, keeping at most two', () => {
    expect(toggleShortcut(['favorite'], 'share')).toEqual(['favorite', 'share']);
    expect(toggleShortcut(['favorite', 'share'], 'download')).toEqual(['favorite', 'share']);
    expect(toggleShortcut(['favorite', 'share'], 'favorite')).toEqual(['share']);
  });
});
