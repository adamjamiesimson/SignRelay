"use client";

import { useEffect, useState, type RefObject } from "react";

const WIDTH = 24, HEIGHT = 18;
/** Mean brightness (0–255) of RGBA pixels. */
export function brightness(pixels: Uint8ClampedArray) {
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) sum += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
  return sum / (pixels.length / 4);
}

/** Looks at a 24×18 copy of the preview every two seconds. It only advises the
 * person about light; recognition is unaffected and nothing is kept. */
export function useLowLight(video: RefObject<HTMLVideoElement | null>, active: boolean) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (!active) return;
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH; canvas.height = HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const check = () => {
      const source = video.current;
      if (!context || !source || source.readyState < 2 || document.hidden) return;
      try {
        context.drawImage(source, 0, 0, WIDTH, HEIGHT);
        const level = brightness(context.getImageData(0, 0, WIDTH, HEIGHT).data);
        // Separate thresholds, so the advice does not flicker at the edge.
        setDark(current => (current ? level < 58 : level < 44));
      } catch { /* A frame that cannot be read says nothing about light. */ }
    };
    const first = window.setTimeout(check, 700), timer = window.setInterval(check, 2000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); setDark(false); };
  }, [video, active]);
  return active && dark;
}
