"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

const query = "(prefers-reduced-motion: reduce)";
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);

/** Reads theme colours for canvas drawing and re-reads them when the theme changes. */
export function useCanvasColours<T extends string>(ref: RefObject<HTMLElement | null>, names: readonly T[]) {
  const colours = useRef({} as Record<T, string>);
  const [version, setVersion] = useState(0);
  const key = names.join();
  useEffect(() => {
    const read = () => {
      if (!ref.current) return;
      const style = getComputedStyle(ref.current);
      for (const name of key.split(",") as T[]) colours.current[name] = style.getPropertyValue(name).trim();
      setVersion(value => value + 1);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", read);
    return () => { observer.disconnect(); media.removeEventListener("change", read); };
  }, [ref, key]);
  return { colours, version };
}

/** Runs `draw` each frame while the element is on screen and the tab is visible. */
export function useFrames(ref: RefObject<HTMLElement | null>, active: boolean, draw: (now: number) => void) {
  const latest = useRef(draw);
  useEffect(() => { latest.current = draw; });
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    let frame = 0, visible = true;
    const tick = (now: number) => { latest.current(now); frame = requestAnimationFrame(tick); };
    const update = () => {
      cancelAnimationFrame(frame); frame = 0;
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    update();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener("visibilitychange", update); };
  }, [ref, active]);
}

/** Sizes a canvas to its box at the device's resolution; returns CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const context = canvas.getContext("2d");
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  context?.clearRect(0, 0, width, height);
  return { context, width, height };
}
