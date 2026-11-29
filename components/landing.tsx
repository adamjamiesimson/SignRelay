"use client";

import Link from "next/link";
import { LockKeyhole, Pause, Play } from "lucide-react";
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
          <p className="cine-kicker">Sign language recognition</p>
          <h1 id="hero-title">Communication <br className="cine-desktop-break" /><em>without barriers.</em></h1>
          <p>SignRelay turns supported signs into words you can read, edit and speak. It runs in your browser.</p>
          <div className="hero-actions cine-hero-actions">
            <button type="button" className="cine-primary" onClick={onStart}>Start signing</button>
            <button type="button" className="cine-quiet" onClick={onTour}>Take the tour</button>
          </div>
        </div>
        <ParticleHand active={motion.active} hero={hero} />
        <div className="cine-hero-bottom">
          <Link href="/how-it-works">How it works</Link>
          <span className="cine-local"><LockKeyhole aria-hidden="true" size={15} /> On-device by design</span>
          {motion.allowed && <button type="button" className="cine-motion" onClick={motion.toggle}
            aria-label="Pause homepage motion" aria-pressed={motion.paused}>
            {motion.paused ? <Play aria-hidden="true" size={14} /> : <Pause aria-hidden="true" size={14} />}
            <span>{motion.paused ? "Resume motion" : "Pause motion"}</span>
          </button>}
        </div>
      </section>

      <section className="cine-wrap cine-home-languages" id="languages" aria-label="Choose a sign language">
        <details className="cine-picker">
          <summary>Choose a sign language <span>{MODEL_ADAPTERS[selected].shortName} selected</span></summary>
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
