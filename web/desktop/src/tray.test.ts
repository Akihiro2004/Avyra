import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { on: vi.fn(), whenReady: () => new Promise(() => {}) } }));

const { popupBounds } = await import('./tray');

describe('popupBounds', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };

  it('sits above a taskbar at the bottom, centred on the icon', () => {
    expect(popupBounds({ x: 1700, y: 1050, width: 24, height: 24 }, { x: 0, y: 0 }, area, 268, 300)).toEqual({
      x: 1578, y: 736, width: 268, height: 300,
    });
  });

  it('sits below a menu bar at the top and stays on screen at the edge', () => {
    const top = { x: 0, y: 24, width: 1440, height: 876 };
    expect(popupBounds({ x: 1420, y: 0, width: 22, height: 24 }, { x: 0, y: 0 }, top, 268, 300)).toEqual({
      x: 1166, y: 32, width: 268, height: 300,
    });
  });
});
