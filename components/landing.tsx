"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { SIGNS, type SignName } from "@/lib/hand-figure";
import { MotionTrace } from "@/lib/motion-trace";
import { LanguagePicker } from "./language-picker";
import { RelayLine } from "./figure/relay-line";
import { SigningHand, type DemoPhase } from "./figure/signing-hand";
import { useReducedMotion } from "./figure/use-motion";
import { RelayWord } from "./figure/word";

type Props = { selected: LanguageId; onSelect: (language: LanguageId) => unknown; onStart: () => void; reachable: LanguageId[] | null };
const ORDER: readonly SignName[] = ["YES", "HELLO", "NO"];

export function Landing({ selected, onSelect, onStart, reachable }: Props) {
  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Your signs, in words.</h1>
          <p className="lead">Sign to your camera. Check the word. Show it, or say it aloud.</p>
          <div className="hero-actions">
            <button type="button" className="button primary large" onClick={onStart}>Start signing</button>
          </div>
          <p className="hero-note">Video never leaves your device.</p>
        </div>
        <HeroFigure />
      </section>

      <section className="section" id="languages" aria-labelledby="languages-title">
        <div className="section-heading">
          <h2 id="languages-title">Choose your language</h2>
          <Link className="text-link" href="/languages">What each one can do <ArrowRight aria-hidden="true" size={18} /></Link>
        </div>
        <LanguagePicker reachable={reachable} selected={selected} onSelect={onSelect} />
        <div className="language-continue">
          <button type="button" className="button primary" onClick={onStart}>Continue with {MODEL_ADAPTERS[selected].shortName}</button>
        </div>
      </section>
    </div>
  );
}

/** The product in miniature: a drawn hand, the line its movement makes, and the word. */
function HeroFigure() {
  const trace = useMemo(() => new MotionTrace(), []);
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(true);
  const [view, setView] = useState<{ sign: SignName; phase: DemoPhase }>({ sign: ORDER[0], phase: "signing" });
  return (
    <figure className="hero-figure">
      <SigningHand signs={ORDER} playing={playing} trace={trace} label="Drawing of a hand signing Yes, Hello and No in American Sign Language"
        onPhase={(sign, phase) => setView({ sign, phase })} />
      <div className="hero-relay">
        <RelayLine trace={trace} live={playing} />
        <div className="hero-word">
          <span aria-hidden="true">{view.phase !== "signing" && <RelayWord as="span" key={view.sign} state={view.phase === "added" ? "added" : "suggested"}>{SIGNS[view.sign].text}</RelayWord>}</span>
          <div className="hero-figure-controls">
            <figcaption>Illustration, not live</figcaption>
            {!reduced && <button type="button" className="icon-button" onClick={() => setPlaying(value => !value)}
              aria-label={playing ? "Pause illustration" : "Play illustration"} title={playing ? "Pause" : "Play"}>
              {playing ? <Pause aria-hidden="true" size={18} /> : <Play aria-hidden="true" size={18} />}
            </button>}
          </div>
        </div>
      </div>
    </figure>
  );
}
