import { describe, expect, it } from 'vitest';
import { eqMakeupDb, matchPreset, matchProfile, SOUND_PROFILES } from './sound';

describe('sound', () => {
  it('names a profile only while every setting matches it', () => {
    const party = { ...SOUND_PROFILES.Party!, bands: [...SOUND_PROFILES.Party!.bands] };
    expect(matchProfile(party)).toBe('Party');
    expect(matchProfile({ ...party, bass: 4 })).toBeNull();
    expect(matchPreset(party.bands)).toBe('Electronic');
  });

  it('takes back half of the biggest boost', () => {
    expect(eqMakeupDb([6, 0, -3])).toBe(-3);
    expect(eqMakeupDb([-6, -2])).toBe(-0);
  });
});
