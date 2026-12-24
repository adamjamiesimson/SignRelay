"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdaptProvider, Camera, CorrectPrediction, DataControls, TeachSign, useAdapt, useEngineStatus, VocabularyManager } from "@/components/adapt";
import type { PersonalSign } from "@/lib/adapt/types";
import { LANGUAGE_IDS, MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import type { VisionFrame } from "@/lib/vision-types";
import styles from "./page.module.css";

/** Development sandbox for SignRelay Adapt. Removed from public exports unless the feature is enabled. */
export default function AdaptLabPage() {
  const [language, setLanguage] = useState<LanguageId>("asl");
  // ?engine=v4l-adapt5 tries another configuration (lib/adapt/configurations.ts) here only.
  const [engine] = useState(() => typeof window === "undefined" ? undefined : new URLSearchParams(window.location.search).get("engine") ?? undefined);
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div><Link href="/">SignRelay</Link><h1>Personal signs lab</h1></div>
        <label>Sign language
          <select value={language} onChange={event => setLanguage(event.target.value as LanguageId)}>
            {LANGUAGE_IDS.map(id => <option key={id} value={id}>{MODEL_ADAPTERS[id].shortName}</option>)}
          </select>
        </label>
      </header>
      <AdaptProvider language={language} configuration={engine} fallback={<p role="status">Opening your saved signs…</p>}><Lab /></AdaptProvider>
    </main>
  );
}

type View = "teach" | "try" | "signs" | "settings";
const VIEWS: Record<View, string> = { teach: "Teach", try: "Try", signs: "My signs", settings: "Settings" };

function Lab() {
  const { store, session, language } = useAdapt();
  const status = useEngineStatus();
  const [view, setView] = useState<View>("teach");
  const [target, setTarget] = useState<{ sign?: PersonalSign; key: number }>({ key: 0 });
  const [phrase, setPhrase] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  // Read through a ref: the camera loop outlives language changes.
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const onFrame = useCallback((frame: VisionFrame) => sessionRef.current?.pushFrame(frame).reason ?? "hands", []);
  const onStop = useCallback(() => sessionRef.current?.reset(), []);
  const open = (next: View, sign?: PersonalSign) => { setView(next); setTarget(current => ({ sign, key: current.key + 1 })); };

  return (
    <div className={styles.grid}>
      <div className={styles.stage}>
        <Camera onFrame={onFrame} onStop={onStop} onReady={setReady} />
        <p className={styles.engine} role="status">
          {status.state === "off" ? "Personal matching is off. Turn it on in Settings." : status.state === "starting" ? "Loading the matching model…" : status.state === "failed" ? "Personal matching is not running." : status.updating ? `Updating your signs for a new model. ${status.updating} recordings left. You can keep signing.` : status.network ? `Matching with the ${status.model} embedding.` : "Matching with hand landmarks only."}
        </p>
        {phrase.length > 0 && <div className={styles.phrase}><p>{phrase.join(" ")}</p><button type="button" className="button ghost small" onClick={() => setPhrase([])}>Clear</button></div>}
      </div>
      <div>
        <nav className={styles.views} aria-label="Personal signs">
          {(Object.keys(VIEWS) as View[]).map(id => <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => open(id)}>{VIEWS[id]}</button>)}
        </nav>
        {view === "teach" && <TeachSign key={`${language}-${target.key}`} sign={target.sign && store.sign(target.sign.id)} cameraReady={ready} onClose={() => open("signs")} />}
        {view === "try" && <CorrectPrediction key={language} onAccept={text => setPhrase(words => [...words, text])} onCorrect={text => setPhrase(words => [...words, text])} />}
        {view === "signs" && <VocabularyManager key={language} onAddExamples={sign => open("teach", sign)} />}
        {view === "settings" && <DataControls />}
      </div>
    </div>
  );
}
