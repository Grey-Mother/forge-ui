import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { dropDrafts } from '../lib/drafts';
import { dropStartAsks } from '../lib/startAnyway';
import { toast } from '../lib/toast';

afterEach(() => {
  cleanup();
  localStorage.clear();
  toast('');
  dropDrafts();
  dropStartAsks();
});

// jsdom has no layout, so nothing ever scrolls into view.
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver;

// Nor media queries: none matches, and none ever changes.
globalThis.matchMedia ??= (media) =>
  Object.assign(new EventTarget(), { media, matches: false }) as MediaQueryList;

// jsdom has no modal dialogs or popovers.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
