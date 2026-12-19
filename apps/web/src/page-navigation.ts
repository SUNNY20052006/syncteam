import { flushSync } from 'react-dom';

let active: ViewTransition | undefined;
let sequence = 0;

export function updatePage(update: () => void, slide: boolean | 'back' = false) {
  const current = ++sequence;
  active?.skipTransition();
  const root = document.documentElement;
  if (
    !slide ||
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    root.removeAttribute('data-auth-slide');
    update();
    return;
  }
  root.setAttribute('data-auth-slide', slide === 'back' ? 'back' : '');
  const transition = document.startViewTransition(() => {
    // A newer click or history navigation supersedes an update still awaiting its snapshot.
    if (current === sequence) flushSync(update);
  });
  active = transition;
  void transition.ready.catch(() => {});
  void transition.finished
    .catch(() => {})
    .finally(() => {
      if (active !== transition) return;
      active = undefined;
      root.removeAttribute('data-auth-slide');
    });
}
