import { screen } from '@testing-library/react';
import { vi } from 'vitest';
import { useToast } from '../lib/toast';

export interface Write {
  url: string;
  method?: string;
  body: unknown;
}

/** Every request with a method that went to the stubbed `fetch`: the writes sent to forge. */
export function writes(): Write[] {
  const sent: Write[] = vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([url, init]) => ({
      url: String(url),
      method: init?.method,
      body: JSON.parse(String(init?.body)) as unknown,
    }));

  return sent;
}

/** Renders the toast, which the app shell shows and a page test does not mount. */
export function ToastProbe() {
  return <output aria-label="toast">{useToast()}</output>;
}

export const toastText = (): string =>
  screen.getByRole('status', { name: 'toast' }).textContent ?? '';
