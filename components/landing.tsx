"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, CirclePlay, LockKeyhole, Pause, Play } from "lucide-react";
import { useRef } from "react";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { useHomeMotion } from "./cinematic/motion";
import { ParticleHand } from "./cinematic/particle-hand";
import { LanguagePicker } from "./language-picker";
import "./cinematic/home.css";

type Props = {
  selected: LanguageId;
  onSelect: (language: LanguageId) => unknown;
  onStart: () => void;
  onTour: () => void;
};

export function Landing({ selected, onSelect, onStart, onTour }: Props) {
  const motion = useHomeMotion();
  const hero = useRef<HTMLElement>(null);

  return (
    <div className="cine-home" data-motion={motion.active ? "on" : "off"}>
      <section className="cine-hero hero cine-wrap" aria-labelledby="hero-title" ref={hero}>
        <div className="cine-hero-copy">
          <h1 id="hero-title">Your signs,<br /><em>in words.</em></h1>
          <p>Turn individual signs into text you can edit, share or read aloud.</p>
          <div className="hero-actions cine-hero-actions">
            <button type="button" className="cine-primary" onClick={onStart}>Start signing <ArrowUpRight size={18} aria-hidden="true" /></button>
            <button type="button" className="cine-quiet" onClick={onTour}><CirclePlay size={20} strokeWidth={1.5} aria-hidden="true" /> Take the tour</button>
          </div>
          <small className="cine-local"><LockKeyhole aria-hidden="true" size={14} /> Camera footage stays on your device.</small>
        </div>
        <div className="sign-study">
          <svg className="sign-trace" viewBox="0 0 700 700" fill="none" aria-hidden="true">
            {Array.from({ length: 13 }, (_, i) => (
              <path key={i} stroke="currentColor" strokeWidth=".8" opacity={0.42 - i * 0.024}
                pathLength="1" d={`M -65 ${455 + i * 8} C 130 ${630 - i * 7}, 235 ${590 - i * 16}, 375 358 S 608 ${103 + i * 15}, 765 ${203 - i * 8}`} />
            ))}
          </svg>
          <ParticleHand active={motion.active} hero={hero} />
          {motion.allowed && <button type="button" className="cine-motion" onClick={motion.toggle}
            title={motion.paused ? "Resume motion" : "Pause motion"} aria-label="Pause homepage motion" aria-pressed={motion.paused}>
            {motion.paused ? <Play aria-hidden="true" size={14} /> : <Pause aria-hidden="true" size={14} />}
          </button>}
        </div>
      </section>

      <section className="cine-wrap cine-home-languages" id="languages" aria-label="Choose a sign language">
        <details className="cine-picker">
          <summary>Choose a sign language <span>{MODEL_ADAPTERS[selected].shortName} <ChevronDown size={17} aria-hidden="true" /></span></summary>
          <LanguagePicker selected={selected} onSelect={onSelect} />
          <div className="language-continue">
            <button type="button" className="cine-primary" onClick={onStart}>Open {MODEL_ADAPTERS[selected].shortName} workspace</button>
            <Link className="cine-quiet" href="/languages">Compare workspaces</Link>
          </div>
        </details>
      </section>
    </div>
  );
}
