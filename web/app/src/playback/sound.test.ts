import { describe, expect, it } from 'vitest';
import { cloneBands } from './eq/model';
import { matchPreset, matchProfile, SOUND_PROFILES } from './sound';

describe('sound', () => {
  it('names a profile only while every setting matches it', () => {
    const party = SOUND_PROFILES.Party!();
    const tuned = { ...party, bands: cloneBands(party.bands) };
    expect(matchProfile(tuned)).toBe('Party');
    expect(matchProfile({ ...tuned, bass: 4 })).toBeNull();
    expect(matchPreset(tuned.bands)).toBe('Electronic');
    expect(matchProfile({ ...tuned, bands: tuned.bands.map((b, i) => (i ? b : { ...b, gain: b.gain + 1 })) })).toBeNull();
  });
});
