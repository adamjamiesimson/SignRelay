import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

const reducedMotion = "(prefers-reduced-motion: reduce)";
const motionKey = "signrelay.home-motion.v1";
const motionEvent = "signrelay:home-motion";
let memoryPaused = false;
let introductionPlayed = false;

function subscribe(callback: () => void) {
  const media = matchMedia(reducedMotion);
  media.addEventListener("change", callback);
  window.addEventListener(motionEvent, callback);
  return () => {
    media.removeEventListener("change", callback);
    window.removeEventListener(motionEvent, callback);
  };
}

function isPaused() {
  try { return sessionStorage.getItem(motionKey) === "paused"; } catch { return memoryPaused; }
}

function canAnimate() {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !matchMedia(reducedMotion).matches && !network?.saveData;
}

export function useHomeMotion() {
  const allowed = useSyncExternalStore(subscribe, canAnimate, () => false);
  const paused = useSyncExternalStore(subscribe, isPaused, () => false);
  return {
    allowed,
    active: allowed && !paused,
    paused,
    toggle() {
      memoryPaused = !paused;
      try { sessionStorage.setItem(motionKey, memoryPaused ? "paused" : "active"); } catch {}
      window.dispatchEvent(new Event(motionEvent));
    },
  };
}

export function playIntroduction() {
  if (introductionPlayed || window.location.hash || window.scrollY > 20) return false;
  introductionPlayed = true;
  const key = "signrelay.home-intro.v1";
  try {
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "seen");
  } catch {}
  return true;
}

export function useNearViewport(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    if (!("IntersectionObserver" in window)) {
      const frame = requestAnimationFrame(() => setNear(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "180px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, ref]);
  return enabled && near;
}

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const mix = (a: number, b: number, ratio: number) => a + (b - a) * ratio;

/** Each scene can demand frames only while visible and while its state is changing. */
export function visibleFrames(element: Element, draw: (time: number, dt: number) => boolean, pause?: () => void) {
  let visible = !("IntersectionObserver" in window);
  let frame = 0;
  let last = 0;
  function wake() {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function tick(time: number) {
    frame = 0;
    const dt = last ? Math.min((time - last) / 1000, 0.05) : 1 / 60;
    last = time;
    if (draw(time, dt)) wake();
    else last = 0;
  }
  function sync() {
    if (visible && !document.hidden) {
      wake();
      return;
    }
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    pause?.();
  }
  const observer = "IntersectionObserver" in window ? new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }) : null;
  observer?.observe(element);
  document.addEventListener("visibilitychange", sync);
  wake();
  return {
    wake,
    dispose() {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", sync);
    },
  };
}

export function useScrollScene(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  draw: (element: HTMLElement, dt: number) => boolean,
) {
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    const scene = visibleFrames(element, (_time, dt) => draw(element, dt));
    window.addEventListener("scroll", scene.wake, { passive: true });
    window.addEventListener("resize", scene.wake);
    return () => {
      scene.dispose();
      window.removeEventListener("scroll", scene.wake);
      window.removeEventListener("resize", scene.wake);
    };
  }, [active, draw, ref]);
}
