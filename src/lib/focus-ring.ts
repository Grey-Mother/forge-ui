// The focus ring shows from a Tab until the pointer is used: `data-tabbed` is what index.css goes by.
const root: HTMLElement = document.documentElement;

export const hideFocusRing = (): void => root.removeAttribute('data-tabbed');

// NOTE: captured, so nothing that stops the event hides it from here.
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Tab') root.setAttribute('data-tabbed', '');
  },
  true,
);
document.addEventListener('pointerdown', hideFocusRing, true);
