"use client";

import Link from "next/link";
import { ArrowDown, LockKeyhole, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { FeatureGallery } from "./cinematic/feature-gallery";
import { LanguageCylinder } from "./cinematic/language-cylinder";
import { playIntroduction, useHomeMotion } from "./cinematic/motion";
import { ParticleHand } from "./cinematic/particle-hand";
import { ProductStory } from "./cinematic/product-story";
import { TrackingReveal } from "./cinematic/tracking-reveal";
import { HeroPreview } from "./hero-preview";
import { LanguagePicker } from "./language-picker";
import "./cinematic/home.css";

type Props = {
  selected: LanguageId;
  onSelect: (language: LanguageId) => unknown;
  onStart: () => void;
};

export function Landing({ selected, onSelect, onStart }: Props) {
  const language = MODEL_ADAPTERS[selected];
  const motion = useHomeMotion();
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!motion.active || !element) return;
    const frame = requestAnimationFrame(() => {
      if (playIntroduction()) element.dataset.introduction = "playing";
    });
    return () => {
      cancelAnimationFrame(frame);
      delete element.dataset.introduction;
    };
  }, [motion.active]);

  return (
    <div className="cine-home" ref={root} data-motion={motion.active ? "on" : "off"}>
      <div className="cine-introduction" aria-hidden="true" />
      <section className="cine-hero hero cine-wrap" aria-labelledby="hero-title" ref={hero}>
        <div className="cine-hero-copy">
          <p className="cine-kicker">Sign language recognition</p>
          <h1 id="hero-title">Communication <br className="cine-desktop-break" /><em>without barriers.</em></h1>
          <p>SignRelay turns supported signs into words you can read, edit and speak. It runs in your browser.</p>
          <div className="hero-actions cine-hero-actions">
            <button type="button" className="cine-primary" onClick={onStart}>Start signing</button>
            <a className="cine-quiet" href="#how-it-works">How it works</a>
          </div>
        </div>
        <ParticleHand active={motion.active} hero={hero} />
        <div className="cine-hero-bottom">
          <a href="#why-signrelay"><ArrowDown aria-hidden="true" size={16} /> Explore SignRelay</a>
          <span className="cine-local"><LockKeyhole aria-hidden="true" size={15} /> On-device by design</span>
          {motion.allowed && <button type="button" className="cine-motion" onClick={motion.toggle}
            aria-label="Pause homepage motion" aria-pressed={motion.paused}>
            {motion.paused ? <Play aria-hidden="true" size={14} /> : <Pause aria-hidden="true" size={14} />}
            <span>{motion.paused ? "Resume motion" : "Pause motion"}</span>
          </button>}
        </div>
      </section>

      <section className="cine-problem cine-wrap" id="why-signrelay" aria-labelledby="why-title">
        <p className="cine-kicker">Why SignRelay</p>
        <div>
          <h2 id="why-title">When we don’t share a language, <em>conversation can stop.</em></h2>
          <p>SignRelay explores how browser-based recognition can help people understand supported signs in everyday exchanges. It’s a research tool, and results should be checked by the people using it.</p>
        </div>
      </section>

      <ProductStory active={motion.active} />

      <section className="cine-technology cine-wrap" id="sign-demo" aria-labelledby="tracking-title">
        <div className="cine-technology-copy">
          <p className="cine-kicker">Inside the tracker</p>
          <h2 id="tracking-title">See what our<br />AI sees.</h2>
          <p>Finger joints, hands and the upper body trace a sign over time. Explore the landmark layer on this illustrative frame.</p>
          <dl className="cine-tracking-legend">
            <div><dt><i />Joint locations</dt><dd>21 points per hand</dd></div>
            <div><dt><i />Motion paths</dt><dd>Changes across frames</dd></div>
          </dl>
          {motion.active && <p className="cine-reveal-instruction">Move across the image or use Show landmarks.</p>}
        </div>
        <TrackingReveal active={motion.active} />
        <details className="cine-demo-disclosure" onToggle={event => setDemo(event.currentTarget.open)}>
          <summary>View the transcript illustration</summary>
          {demo && <HeroPreview motionAllowed={motion.active} />}
        </details>
      </section>

      <section className="cine-languages cine-wrap" id="languages" aria-labelledby="languages-title">
        <div className="cine-section-lead">
          <p className="cine-kicker">Language workspaces</p>
          <h2 id="languages-title">Many languages.<br />One platform.</h2>
          <p>Automatic models are experimental. Signer-taught workspaces use examples you record on your device.</p>
        </div>
        <LanguageCylinder active={motion.active} selected={selected} onSelect={onSelect} />
        <details className="cine-picker" open>
          <summary>Search and choose a language</summary>
          <LanguagePicker selected={selected} onSelect={onSelect} />
        </details>
        <div className="language-continue">
          <button type="button" className="cine-primary" onClick={onStart}>Open {language.shortName} workspace</button>
        </div>
      </section>

      <FeatureGallery active={motion.active} />

      <section className="cine-privacy" aria-labelledby="privacy-title">
        <div className="cine-wrap cine-privacy-inner">
          <div className="cine-privacy-icon" aria-hidden="true"><LockKeyhole size={52} strokeWidth={0.85} /></div>
          <div>
            <p className="cine-kicker">Privacy</p>
            <h2 id="privacy-title">Your camera.<br />Your data.</h2>
            <p>Camera frames stay in memory on your device. Saved transcripts and the landmark examples you choose to teach stay in your browser. Some speech voices use online services.</p>
            <Link className="cine-quiet" href="/privacy">Read our privacy policy</Link>
          </div>
        </div>
      </section>

      <section className="cine-closing cine-wrap" aria-labelledby="closing-title">
        <p className="cine-kicker">Try SignRelay</p>
        <h2 id="closing-title">Communication<br /><em>starts here.</em></h2>
        <button type="button" className="cine-primary" onClick={onStart}>Open translator</button>
      </section>
    </div>
  );
}
