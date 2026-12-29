import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { Dialog } from './Dialog';

describe('a dialog in one that cannot be closed yet', () => {
  let closeOuter: Mock<() => void>;
  let closeInner: Mock<() => void>;
  let outer: HTMLElement;
  let inner: HTMLElement;

  beforeEach(() => {
    closeOuter = vi.fn();
    closeInner = vi.fn();
    render(
      <Dialog title="Outer" onClose={closeOuter} busy>
        <Dialog title="Inner" onClose={closeInner}>
          An image
        </Dialog>
      </Dialog>,
    );
    outer = screen.getByRole('dialog', { name: 'Outer' });
    inner = screen.getByRole('dialog', { name: 'Inner' });
  });

  it('closes alone', () => {
    const reopen: Mock = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    fireEvent(inner, new Event('close'));
    expect(closeInner).toHaveBeenCalledOnce();
    expect(closeOuter).not.toHaveBeenCalled();
    expect(reopen).not.toHaveBeenCalled();
  });

  it('can be cancelled, which the outer one cannot', () => {
    const ofInner: Event = createEvent('cancel', inner, { cancelable: true });
    const ofOuter: Event = createEvent('cancel', outer, { cancelable: true });
    fireEvent(inner, ofInner);
    fireEvent(outer, ofOuter);
    expect(ofInner.defaultPrevented).toBe(false);
    expect(ofOuter.defaultPrevented).toBe(true);
  });
});
