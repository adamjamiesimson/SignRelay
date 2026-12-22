import { Check, Hand } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clamp, visibleFrames } from "./motion";

export function FeatureGallery({ active, recorded }: { active: boolean; recorded: boolean }) {
  const [word, setWord] = useState("Thank you");
  const panel = useRef<HTMLDivElement>(null);
  const motion = useRef<ReturnType<typeof visibleFrames> | null>(null);
  const impulse = useRef(0);
  useEffect(() => {
    const element = panel.current;
    if (!active || !element) return;
    let position = 0, velocity = 0, lastScroll = window.scrollY;
    const frames = visibleFrames(element, (_time, dt) => {
      const scroll = window.scrollY;
      const speed = clamp((scroll - lastScroll) / Math.max(dt, 0.012), -2600, 2600);
      lastScroll = scroll;
      velocity += impulse.current + (speed * 0.024 - position * 108 - velocity * 13) * dt;
      impulse.current = 0;
      position += velocity * dt;
      const pinch = clamp(position, -0.095, 0.095);
      element.style.setProperty("--pinch", String(pinch));
      element.style.setProperty("--pinch-strength", String(Math.abs(pinch)));
      return Math.abs(position) + Math.abs(velocity) > 0.0007;
    });
    motion.current = frames;
    window.addEventListener("scroll", frames.wake, { passive: true });
    return () => {
      frames.dispose();
      window.removeEventListener("scroll", frames.wake);
      motion.current = null;
      element.style.removeProperty("--pinch");
      element.style.removeProperty("--pinch-strength");
    };
  }, [active]);

  useEffect(() => {
    if (recorded) {
      impulse.current = 1.55;
      motion.current?.wake();
    }
  }, [recorded]);

  return (
    <div className="tour-personal">
      <div className="tour-recorder" ref={panel} data-recorder-step={recorded ? 2 : 1}>
        <div className="cine-feature-skin" aria-hidden="true" />
        <div className="personal-example">
          {recorded ? <Check size={32} aria-hidden="true" /> : <Hand size={32} aria-hidden="true" />}
          {recorded ? <strong>{word.trim() || "Thank you"}</strong> :
            <label>Choose a word or phrase
              <input value={word} onFocus={event => event.target.select()} onChange={event => setWord(event.target.value)}
                maxLength={38} placeholder="Thank you" autoComplete="off" />
            </label>}
          <p role="status">{recorded ? "One practice recording complete. Nothing was saved." : "Practice only. Your camera stays off."}</p>
        </div>
      </div>
    </div>
  );
}
