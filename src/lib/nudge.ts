import type { Problems } from '../components/Field';

const SHAKE: Keyframe[] = [0, -8, 7, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` }));

/**
 * Points at what a form still needs: focuses the first field with a problem and gives the form's
 * dialog (or the form) a small shake. The errors themselves show under their fields.
 */
export function nudge(form: HTMLFormElement, problems: Problems): void {
  const first = Array.from(form.elements).find(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && !!problems[el.getAttribute('name') ?? ''],
  );
  first?.focus();

  const box: HTMLElement = form.closest('dialog') ?? form;
  const still: boolean = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (!still && typeof box.animate === 'function')
    box.animate(SHAKE, { duration: 380, easing: 'ease-out' });
}
