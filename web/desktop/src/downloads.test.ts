import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ protocol: {}, session: {}, shell: {} }));

const { parseRange } = await import('./downloads');

describe('avyra-local ranges', () => {
  it('serves what the player asks for, within the file', () => {
    expect(parseRange(null, 1000)).toBe('whole');
    expect(parseRange('bytes=0-', 1000)).toEqual([0, 999]);
    expect(parseRange('bytes=100-199', 1000)).toEqual([100, 199]);
    expect(parseRange('bytes=900-5000', 1000)).toEqual([900, 999]);
    expect(parseRange('bytes=-200', 1000)).toEqual([800, 999]);
    expect(parseRange('bytes=1000-', 1000)).toBeNull();
  });
});
