/** Carries an added word from where it was suggested to its place in the
 * transcript. A copy moves, so layout and assistive technology see only the
 * finished transcript. */
const SPRING = "linear(0, 0.012, 0.05, 0.196 9.6%, 0.63 23.8%, 0.823 31.6%, 0.95 40.4%, 1.012 50%, 1.024 58%, 1.009 78%, 1)";
export type FlightStart = { rect: DOMRect; size: number };

export function markFlight(source: HTMLElement | null | undefined): FlightStart | null {
  if (!source || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return { rect: source.getBoundingClientRect(), size: parseFloat(getComputedStyle(source).fontSize) };
}

export function flyWord(from: FlightStart, target: HTMLElement) {
  const to = target.getBoundingClientRect();
  if (!to.width || typeof target.animate !== "function") return;
  const style = getComputedStyle(target);
  const copy = document.createElement("span");
  copy.textContent = target.textContent;
  copy.setAttribute("aria-hidden", "true");
  copy.className = "word-flight";
  Object.assign(copy.style, { left: `${to.left}px`, top: `${to.top}px`, font: style.font, letterSpacing: style.letterSpacing });
  document.body.append(copy);
  target.style.opacity = "0";
  const scale = from.size / parseFloat(style.fontSize);
  const keyframes = [{ transform: `translate(${from.rect.left - to.left}px, ${from.rect.top - to.top}px) scale(${scale})` }, { transform: "none" }];
  const done = () => { copy.remove(); target.style.opacity = ""; };
  let animation: Animation;
  try { animation = copy.animate(keyframes, { duration: 480, easing: SPRING }); }
  catch { animation = copy.animate(keyframes, { duration: 360, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" }); }
  animation.onfinish = animation.oncancel = done;
}

/** A shared-element page change where the browser supports it. Resolves once the
 * new view is in the document. */
export function changeView(update: () => void): Promise<void> {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || document.hidden || typeof document.startViewTransition !== "function") { update(); return Promise.resolve(); }
  const transition = document.startViewTransition(update);
  // A skipped transition (another began, or the tab was hidden) is not an error.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
  return transition.updateCallbackDone;
}
