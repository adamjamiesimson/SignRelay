"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight, LockKeyhole, Pause, Play } from "lucide-react";
import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, useState } from "react";
import type { OnboardingStatus } from "@/lib/browser-storage";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { FeatureGallery } from "./cinematic/feature-gallery";
import { LanguageCylinder } from "./cinematic/language-cylinder";
import { useHomeMotion } from "./cinematic/motion";
import { ParticleHand } from "./cinematic/particle-hand";
import { ProductStory } from "./cinematic/product-story";
import { TrackingReveal } from "./cinematic/tracking-reveal";
import { LanguagePicker } from "./language-picker";
import "./cinematic/tutorial.css";

const chapters = [
  { short: "Welcome", title: "Meet SignRelay.", body: "Turn supported signs into words you can read, edit and speak.", action: "Choose your language" },
  { short: "Language", title: "Choose your language.", body: "Turn the cylinder, then select a workspace. You can switch languages later.", action: "Explore hand tracking" },
  { short: "Tracking", title: "See what SignRelay sees.", body: "Camera frames become landmarks. Reveal the tracked joints and motion path in this example.", action: "Try the translation demo" },
  { short: "Translation", title: "From movement to meaning.", body: "Try the controls on a fixed example before turning on your camera.", action: "Explore personal signs" },
  { short: "Personal signs", title: "Make it yours.", body: "Rehearse teaching a sign in a practice version of the workspace.", action: "Review privacy" },
  { short: "Ready", title: "You’re ready.", body: "Your camera stays off until you choose Start camera in the workspace.", action: "Open translator" },
] as const;

type Props = {
  selected: LanguageId;
  onSelect: (language: LanguageId) => unknown;
  onClose: (status: OnboardingStatus) => void;
  message: string;
};

export function OnboardingTour({ selected, onSelect, onClose, message }: Props) {
  const [chapter, setChapter] = useState(0);
  const [opening, setOpening] = useState(true);
  const [landmarks, setLandmarks] = useState(false);
  const [backwards, setBackwards] = useState(false);
  const motion = useHomeMotion();
  const heading = useRef<HTMLHeadingElement>(null);
  const stage = useRef<HTMLElement>(null);
  const pendingTransition = useRef<ViewTransition | null>(null);
  const detail = chapters[chapter];
  const language = MODEL_ADAPTERS[selected];

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, [chapter]);
  useLayoutEffect(() => () => { pendingTransition.current?.skipTransition(); }, []);

  function go(next: number) {
    if (next < 0 || next >= chapters.length || next === chapter) return;
    pendingTransition.current?.skipTransition();
    const change = () => { setBackwards(next < chapter); setOpening(false); setChapter(next); };
    if (motion.active && typeof document.startViewTransition === "function") {
      pendingTransition.current = document.startViewTransition(() => {
        flushSync(change);
      });
      return;
    }
    change();
  }

  return (
    <div className="cine-home tutorial-shell" data-motion={motion.active ? "on" : "off"} data-chapter={chapter + 1}
      data-introduction={opening && motion.active ? "playing" : undefined}
      onKeyDown={event => {
        if (event.defaultPrevented || event.target !== heading.current) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          go(chapter + (event.key === "ArrowRight" ? 1 : -1));
        }
      }}>
      <div className="cine-introduction" aria-hidden="true"
        onAnimationEnd={event => { if (event.animationName === "cine-path-line") setOpening(false); }} />
      <header className="tutorial-header">
        <div className="tutorial-brand"><Image src="/signrelay-mark.webp" width={29} height={29} alt="" unoptimized /><span>SignRelay</span></div>
        <div className="tutorial-header-actions">
          {motion.allowed && <button type="button" className="button ghost small" onClick={motion.toggle} aria-pressed={motion.paused}>
            {motion.paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            <span>{motion.paused ? "Resume motion" : "Pause motion"}</span>
          </button>}
          <button type="button" className="button ghost small" onClick={() => onClose("dismissed")}>Skip tour</button>
        </div>
      </header>

      <nav className="tutorial-progress" aria-label="Tutorial chapters">
        <ol>{chapters.map(({ short, title }, index) => <li key={short}>
          <button type="button" onClick={() => go(index)} aria-current={index === chapter ? "step" : undefined}
            aria-label={`Chapter ${index + 1} of ${chapters.length}. ${title}`}>
            <i aria-hidden="true" /><span>{short}</span>
          </button>
        </li>)}</ol>
      </nav>

      <main id="main" className="tutorial-main">
        <div className="tutorial-copy">
          <p className="tutorial-count">Chapter {chapter + 1} of {chapters.length}</p>
          <h1 id="tutorial-title" ref={heading} tabIndex={-1}>{detail.title}</h1>
          <p id="tutorial-description">{detail.body}</p>
        </div>
        {message && <p role="alert" className="notice error">{message}</p>}
        <section className="tutorial-stage" ref={stage} aria-labelledby="tutorial-title" aria-describedby="tutorial-description">
          <div className="tutorial-scene" key={chapter} data-direction={backwards ? "back" : "forward"}>
            {chapter === 0 && <div className="tour-meet">
              <ParticleHand active={motion.active} hero={stage} landmarks={landmarks} />
              <button type="button" className="cine-quiet" aria-pressed={landmarks} onClick={() => setLandmarks(value => !value)}>Show 21 landmarks</button>
            </div>}
            {chapter === 1 && <div className="tour-language">
              <LanguageCylinder active={motion.active} selected={selected} onSelect={onSelect} />
              <details className="cine-picker">
                <summary>Search all languages</summary>
                <LanguagePicker selected={selected} onSelect={onSelect} />
              </details>
              <p className="tour-note">Selected workspace <strong>{language.language}</strong>. Automatic recognition is experimental. Other workspaces use examples you teach.</p>
            </div>}
            {chapter === 2 && <div className="tour-tracking">
              <TrackingReveal active={motion.active} />
              <ul className="tour-positioning"><li>Face the camera in even light.</li><li>Keep both hands and your upper body in frame through the whole sign.</li></ul>
            </div>}
            {chapter === 3 && <div>
              <ProductStory active={motion.active} />
              {(selected === "rsl" || selected === "bdsl") && <p className="tour-note">Your clip workspace captures one complete sign at a time and displays suggestions for you to review.</p>}
            </div>}
            {chapter === 4 && <FeatureGallery active={motion.active} selected={selected} />}
            {chapter === 5 && <div className="tour-finale">
              <div className="cine-privacy-icon" aria-hidden="true"><LockKeyhole size={46} strokeWidth={1} /></div>
              <strong>{language.language}</strong>
              <p>Recognition runs in your browser. Camera frames stay in device memory. Personal examples and saved transcripts stay in this browser. Some speech voices use online services.</p>
            </div>}
          </div>
        </section>
      </main>
      <footer className="tutorial-actions">
        <button type="button" className="button ghost" onClick={() => go(chapter - 1)} disabled={chapter === 0}><ArrowLeft size={17} aria-hidden="true" />Back</button>
        <button type="button" className="cine-primary" onClick={() => chapter === chapters.length - 1 ? onClose("completed") : go(chapter + 1)}>
          {detail.action}<ArrowRight size={18} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
