// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { LiquidSwitch } from './LiquidSwitch';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function tap(el: Element) {
  const opts = { bubbles: true, button: 0, pointerId: 1, clientX: 10 };
  act(() => {
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    (el as HTMLElement).click();
  });
}

function mount(wrapInLabel: boolean) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  const sw = <LiquidSwitch checked={false} onChange={onChange} />;
  act(() => root.render(wrapInLabel ? <label>Row {sw}</label> : <div>{sw}</div>));
  const track = host.querySelector('input')!.parentElement!;
  return { track, onChange, done: () => (act(() => root.unmount()), host.remove()) };
}

describe('LiquidSwitch', () => {
  it('flips on a tap, outside a label', () => {
    const { track, onChange, done } = mount(false);
    tap(track);
    expect(onChange.mock.calls).toEqual([[true]]);
    done();
  });

  it('flips exactly once on a tap inside a label', () => {
    const { track, onChange, done } = mount(true);
    tap(track);
    expect(onChange.mock.calls).toEqual([[true]]);
    done();
  });
});
