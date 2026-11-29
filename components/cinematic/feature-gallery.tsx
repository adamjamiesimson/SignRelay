import Link from "next/link";
import { AudioLines, BookPlus, Check, Hand, LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LanguageId } from "@/lib/model-adapters";
import { clamp, visibleFrames } from "./motion";

const steps = [
  { name: "Choose a word", description: "Type a word or a short phrase in Personal signs.", action: "Choose “Thank you”" },
  { name: "Record examples", description: "Start the camera yourself. Record the complete sign two or three times.", action: "Simulate recording" },
  { name: "Recognize it later", description: "Your browser saves landmark examples and compares later movements with them in the same language.", action: "Replay example" },
] as const;

export function FeatureGallery({ active, selected }: { active: boolean; selected: LanguageId }) {
  const [step, setStep] = useState(0);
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

  function select(next: number) {
    impulse.current = next > step ? 1.55 : -1.55;
    motion.current?.wake();
    setStep(next);
  }

  return (
    <div className="tour-personal">
      {(selected === "bdsl" || selected === "rsl") && <p className="tour-note">Your clip workspace shows suggestions. Choose a live workspace to teach personal signs and use its transcript.</p>}
      <div className="tour-recorder" ref={panel} data-recorder-step={step}>
        <div className="cine-feature-skin" aria-hidden="true" />
        <div className="tour-recorder-body">
          <div className="tour-recorder-heading"><BookPlus size={22} aria-hidden="true" /><span>Personal signs</span><small>Practice interface</small></div>
          <ol className="tour-pipeline" aria-label="Personal sign recording stages">
            {steps.map(({ name }, index) => <li key={name}>
              <button type="button" aria-current={step === index ? "step" : undefined} onClick={() => select(index)}>{name}</button>
            </li>)}
          </ol>
          <div className="selected-word-card">
            <div>
              <strong>{step === 0 ? "Word to teach" : "Thank you"}</strong>
              <small>{step === 0 ? "Choose a word or phrase" : step === 1 ? "0 of 3 examples recorded" : "1 of 3 examples recorded"}</small>
              <span className="example-meter" aria-hidden="true"><i className={step === 2 ? "filled" : undefined}/><i/><i/></span>
            </div>
            {step === 2 ? <Check aria-hidden="true" size={24} /> : <Hand aria-hidden="true" size={24} />}
          </div>
          <p>{steps[step].description}</p>
          <button type="button" className="cine-primary" onClick={() => select((step + 1) % steps.length)}>{steps[step].action}</button>
          <p className="tour-demo-status" role="status">{step === 2 ? "Practice example marked as saved." : ""}</p>
        </div>
      </div>
      <ul className="tour-fact-list">
        <li><AudioLines aria-hidden="true" size={20} /><span>In the live workspace, use the transcript to save or clear words and adjust speech in Voice settings.</span></li>
        <li><LockKeyhole aria-hidden="true" size={20} /><span>Privacy &amp; data → Clear local data removes personal signs, transcripts, preferences and tutorial progress. <Link href="/privacy">See the storage details.</Link></span></li>
      </ul>
    </div>
  );
}
