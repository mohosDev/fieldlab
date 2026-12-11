// Screen-entry motion for the menu/platform screens. One idea, used everywhere: the "stamp"
// (block lands lifted with a long hard shadow, then presses into place). Lists stagger in, capped,
// and only on entry: re-renders after a click (e.g. picking a scenario chip) don't replay it.
const EASE = 'cubic-bezier(.16, 1, .3, 1)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const STAMP: Keyframe[] = [
  { opacity: 0, transform: 'translate(-8px, -8px)', boxShadow: '14px 14px 0 #0b0b0b' },
  { opacity: 1, offset: 0.45 },
  {},
];
const FADE: Keyframe[] = [{ opacity: 0 }, {}];
const DROP: Keyframe[] = [{ opacity: 0, transform: 'translateY(-8px)' }, {}];

function play(el: Element, frames: Keyframe[], delay: number, duration: number) {
  (el as HTMLElement).animate(frames, { duration, delay, easing: EASE, fill: 'backwards' });
}

/** Animate a freshly shown screen. Main blocks stamp; cards in a grid follow at 45 ms steps (max 6). */
export function enterScreen(screen: HTMLElement) {
  if (screen.classList.contains('hud') || screen.id === 's-office') return; // 3D views: no chrome motion over the world
  const r = reduced();
  // The wash over the shared backdrop fades in so a dark → light screen swap isn't a one-frame cut.
  if (screen.classList.contains('page') || screen.classList.contains('processing-page'))
    screen.animate([{ backgroundColor: 'rgba(245, 245, 239, 0)', backdropFilter: 'blur(0px)' }, {}], { duration: 170, easing: 'ease-out' });
  const heads = screen.querySelectorAll(':scope > .card, :scope > .host, .planside, .processing-visual, .processing-sidebar');
  heads.forEach((el, i) => play(el, r ? FADE : STAMP, i * 70, r ? 200 : 420));
  screen.querySelectorAll(':scope > .pagehead, :scope > .launchcol > .brandblock').forEach((el) => play(el, r ? FADE : DROP, 0, r ? 200 : 300));
  const lists = screen.querySelectorAll('.grid, .menu');
  lists.forEach((list) => {
    [...list.children].forEach((el, i) => play(el, r ? FADE : STAMP, 90 + Math.min(i, 6) * 45, r ? 200 : 380));
  });
}

/** Lesson slide change: body slides in from the reading direction of travel. */
export function turnLesson(root: HTMLElement, forward: boolean) {
  if (reduced()) return;
  const dir = document.documentElement.dir === 'ltr' ? 1 : -1;
  root.style.setProperty('--turn', `${(forward ? 18 : -18) * -dir}px`);
  root.classList.add('turning');
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('turning')));
}
