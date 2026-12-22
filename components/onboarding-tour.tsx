"use client";

import Image from "next/image";
import { ArrowLeft, ArrowRight, LockKeyhole, Pause, Play } from "lucide-react";
import { flushSync } from "react-dom";
import { useLayoutEffect, useRef, useState } from "react";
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
  { short: "Hands", title: "Start with a hand.", body: "Move over the hand to scatter the dots. See how they form 21 tracking points.", action: "Show 21 landmarks" },
  { short: "Language", title: "Which language?", body: "Turn the wheel or search for your sign language.", action: "Use language" },
  { short: "Motion", title: "Follow the movement.", body: "Brush over the hands to light up the path. Keep both hands and your upper body in view when signing.", action: "Light up the path" },
  { short: "Words", title: "Is that your word?", body: "Try adding “Hello” to a practice transcript. You can change it before speaking.", action: "Add to transcript" },
  { short: "Personal", title: "Make it yours.", body: "Try naming a personal sign. In a live workspace, record it a few times so SignRelay can learn it.", action: "Simulate recording" },
  { short: "Ready", title: "Ready to sign.", body: "Start the camera when you’re ready. Sign one word at a time and check each result.", action: "Open translator" },
] as const;

type Props = {
  selected: LanguageId;
  onSelect: (language: LanguageId) => unknown;
  onClose: () => void;
  message: string;
};

export function OnboardingTour({ selected, onSelect, onClose, message }: Props) {
  const [chapter, setChapter] = useState(0);
  const [opening, setOpening] = useState(true);
  const [choice, setChoice] = useState(selected);
  const [tried, setTried] = useState(false);
  const [furthest, setFurthest] = useState(0);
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

  const needsAction = chapter !== 1 && chapter !== 5 && !tried;
  function advance() {
    if (needsAction) { setTried(true); return; }
    if (chapter === 1 && onSelect(choice) === false) return;
    if (chapter === chapters.length - 1) { onClose(); return; }
    go(chapter + 1);
  }

  function go(next: number) {
    if (next < 0 || next >= chapters.length || next === chapter) return;
    pendingTransition.current?.skipTransition();
    const change = () => {
      setBackwards(next < chapter);
      setOpening(false);
      setTried(false);
      setFurthest(previous => Math.max(previous, next));
      setChapter(next);
    };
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
          if (event.key === "ArrowLeft") go(chapter - 1);
          else if (chapter < furthest) go(chapter + 1);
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
        </div>
      </header>

      <nav className="tutorial-progress" aria-label="Tutorial chapters">
        <ol>{chapters.map(({ short, title }, index) => <li key={short}>
          <button type="button" disabled={index > furthest} onClick={() => go(index)} aria-current={index === chapter ? "step" : undefined}
            aria-label={`Chapter ${index + 1} of ${chapters.length}. ${title}`}>
            <i aria-hidden="true" /><span>{short}</span>
          </button>
        </li>)}</ol>
      </nav>

      <main id="main" className="tutorial-main">
        <div className="tutorial-copy">
          <h1 id="tutorial-title" ref={heading} tabIndex={-1}>{detail.title.slice(0, detail.title.lastIndexOf(" ") + 1)}<em>{detail.title.slice(detail.title.lastIndexOf(" ") + 1)}</em></h1>
          <p id="tutorial-description" aria-live="polite">{tried && chapter === 0 ? "These points follow your fingers and wrist as you move." :
              tried && chapter === 2 ? "A sequence of hand positions captures motion across time." :
              tried && chapter === 3 ? "Try Speak to hear your word, or edit it first." :
              tried && chapter === 4 ? "In the translator, find your recordings under Personal signs." : detail.body}</p>
        </div>
        {message && <p role="alert" className="notice error">{message}</p>}
        <section className="tutorial-stage" ref={stage} aria-labelledby="tutorial-title" aria-describedby="tutorial-description">
          <div className="tutorial-scene" key={chapter} data-direction={backwards ? "back" : "forward"}>
            {chapter === 0 && <div className="tour-meet">
              <ParticleHand active={motion.active} hero={stage} landmarks={tried} />
            </div>}
            {chapter === 1 && <div className="tour-language">
              <LanguageCylinder active={motion.active} selected={choice} onSelect={setChoice} />
              <details className="cine-picker">
                <summary>Search all languages</summary>
                <LanguagePicker selected={choice} onSelect={id => {
                  setChoice(id);
                  const picker = stage.current?.querySelector("details");
                  if (picker) { picker.open = false; picker.querySelector("summary")?.focus(); }
                }} />
              </details>
              <p className="tour-note">Selected workspace <strong>{MODEL_ADAPTERS[choice].language}</strong></p>
            </div>}
            {chapter === 2 && <div className="tour-tracking">
              <TrackingReveal active={motion.active} tracking={tried} />
            </div>}
            {chapter === 3 && <div>
              <ProductStory confirmed={tried} />
              {(selected === "rsl" || selected === "bdsl") && <p className="tour-note">Your clip workspace captures one complete sign at a time and displays suggestions for you to review.</p>}
            </div>}
            {chapter === 4 && <FeatureGallery active={motion.active} recorded={tried} />}
            {chapter === 5 && <div className="tour-finale">
              <div className="cine-privacy-icon" aria-hidden="true"><LockKeyhole size={46} strokeWidth={1} /></div>
              <strong>{language.language}</strong>
              <p>Camera video stays on this device. Saved signs and transcripts stay in this browser. Some voices send text to online speech services.</p>
            </div>}
          </div>
        </section>
      </main>
      <footer className="tutorial-actions">
        <button type="button" className="button ghost" onClick={() => go(chapter - 1)} disabled={chapter === 0}><ArrowLeft size={17} aria-hidden="true" />Back</button>
        <button type="button" className="cine-primary" onClick={advance}>
          {chapter === 1 ? `Use ${MODEL_ADAPTERS[choice].shortName}` : tried ? "Continue" : detail.action}<ArrowRight size={18} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
