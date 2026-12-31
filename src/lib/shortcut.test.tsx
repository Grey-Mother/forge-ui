import { fireEvent, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useShortcut } from './shortcut';

it('takes a key by its letter, or by its place where the keyboard has no Latin letters', () => {
  const run = vi.fn();
  renderHook(() => useShortcut('e', run));
  fireEvent.keyDown(document, { key: 'E', code: 'KeyE' });
  fireEvent.keyDown(document, { key: 'ק', code: 'KeyE' });
  expect(run).toHaveBeenCalledTimes(2);
  // A Latin keyboard laid out another way: that key is another letter.
  fireEvent.keyDown(document, { key: '.', code: 'KeyE' });
  fireEvent.keyDown(document, { key: 'ק', code: 'KeyT' });
  fireEvent.keyDown(document, { key: 'ק', code: 'KeyE', metaKey: true });
  expect(run).toHaveBeenCalledTimes(2);
});
