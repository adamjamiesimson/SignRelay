"use client";

import { useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { AdaptScope, DataControls, TeachSign, TestSign, useAdapt, VocabularyManager } from "@/components/adapt";
import { learnCorrection } from "@/lib/adapt/correction";
import { AdaptSession } from "@/lib/adapt/session";
import { AdaptStore } from "@/lib/adapt/store";
import type { PersonalSign } from "@/lib/adapt/types";
import type { LanguageId } from "@/lib/model-adapters";
import { TRIAL_SIGN_LIMIT } from "@/lib/recognition-mode";
import styles from "../adapt/adapt.module.css";

/** Loaded only after someone chooses "Learn my signs". The page imports nothing but types from here. */
export type Personal = {
  state: "starting" | "ready" | "failed";
  problem?: string;
  store: AdaptStore | null;
  session: AdaptSession | null;
  learn: typeof learnCorrection;
};

let opened: Promise<AdaptStore> | null = null;
/** One store per page. It follows deletions made elsewhere, so it can stay open. */
function openStore() {
  opened ??= AdaptStore.open({ signLimit: TRIAL_SIGN_LIMIT }).catch(error => { opened = null; throw error; });
  return opened;
}

/** Runs personal recognition for one language and reports it to the page, which feeds it camera frames. */
export function PersonalRecognition({ language, onChange }: { language: LanguageId; onChange: (personal: Personal | null) => void }) {
  useEffect(() => {
    let current = true, session: AdaptSession | null = null;
    const report = (state: Personal["state"], store: AdaptStore | null, problem?: string) => { if (current) onChange({ state, problem, store, session, learn: learnCorrection }); };
    openStore().then(async store => {
      await store.syncLegacy();
      // The choice in Settings is the only switch, so the store's own one must not contradict it.
      if (!store.settings.enabled) await store.updateSettings({ enabled: true });
      if (!current) return;
      const running = session = new AdaptSession(store, language);
      // Read after the session has settled: it restarts itself once, and only the second failure counts.
      const update = () => window.setTimeout(() => {
        const { state, network, problem } = running.status;
        // Without its network Adapt has no general ASL answers, so the ordinary recogniser is the better one.
        const failed = state === "failed" || (state === "ready" && language === "asl" && !network);
        report(failed ? "failed" : state === "ready" ? "ready" : "starting", store, problem);
      }, 0);
      running.onStatus(update);
      update();
    }).catch(error => report("failed", null, error instanceof Error ? error.message : String(error)));
    return () => { current = false; session?.close(); onChange(null); };
  }, [language, onChange]);
  return null;
}

type PanelProps = { personal: Personal; language: LanguageId; cameraReady: boolean; compact: boolean; onStartCamera: () => void;
  /** While teaching or testing, signs belong to this panel and are not offered for the transcript. */
  onBusy: (busy: boolean) => void };

export function PersonalSigns(props: PanelProps) {
  const { store, session } = props.personal;
  if (!store || !session) return <p className="calibration-message" role="status">{props.personal.problem ?? "Opening your signs…"}</p>;
  return <AdaptScope store={store} session={session} language={props.language}><Signs key={props.language} {...props} /></AdaptScope>;
}

type View = { name: "list" } | { name: "teach" | "test"; sign?: PersonalSign };

function Signs({ personal, language, cameraReady, compact, onStartCamera, onBusy }: PanelProps) {
  const { store } = useAdapt();
  const [view, setView] = useState<View>({ name: "list" });
  const busy = view.name !== "list";
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  const count = store.signs({ language }).length, full = store.atSignLimit(language);
  const list = () => setView({ name: "list" });
  const camera = !cameraReady && <button type="button" className="button secondary" onClick={onStartCamera}>Start camera</button>;

  if (view.name === "teach") return (
    <div className="signs-panel personal-signs">{camera}<TeachSign key={view.sign?.id ?? "new"} sign={view.sign && store.sign(view.sign.id)} cameraReady={cameraReady} onClose={list} /></div>
  );
  if (view.name === "test" && view.sign) return (
    <section className="signs-panel personal-signs" aria-labelledby="test-title">
      <h3 id="test-title">Test {view.sign.text}</h3>
      {camera}
      <TestSign sign={view.sign} cameraReady={cameraReady} />
      <p className={styles.muted}>Nothing from a test is learned or added to the transcript.</p>
      <div className={styles.row}><button type="button" className="button primary" onClick={list}>Done</button></div>
    </section>
  );
  return (
    <section className="signs-panel personal-signs" aria-labelledby="signs-title">
      <h2 id="signs-title" className="sr-only">My signs</h2>
      <div className="personal-head">
        <div>
          <strong>{count} of {store.signLimit} signs</strong>
          <p className={styles.muted}>{full ? "The trial is full. Delete a sign to teach another. You can still add examples." : "Teach a word or name, your way."}</p>
        </div>
        <button type="button" className="button primary" disabled={full} onClick={() => setView({ name: "teach" })}><GraduationCap aria-hidden="true" size={20} />Teach a sign</button>
      </div>
      {personal.state === "failed" && <p className="notice compact error" role="alert">Your signs are kept, but they cannot be recognised right now. Standard recognition is running instead. {personal.problem}</p>}
      {personal.state === "starting" && <p className="calibration-message" role="status">Loading recognition for your signs…</p>}
      {(!compact || count > 0) && <VocabularyManager titled={false} onAddExamples={sign => setView({ name: "teach", sign })} onTest={sign => setView({ name: "test", sign })} />}
      {!compact && <>
        <details className="personal-more">
          <summary>How well this works</summary>
          <p>In our tests, taught signs were read correctly about 3 times in 4, against about 1 in 4 without teaching.
            With 25 signs, about 1 in 10 signs that nobody had taught was still taken for one of them. That is why the trial stops at {TRIAL_SIGN_LIMIT}, and why you confirm every word.</p>
          <p>Two or three clear examples are usually enough. More rarely help. The tests used recordings of ASL signers, so your results will differ.</p>
        </details>
        <details className="personal-more"><summary>Learning, backup and deletion</summary><DataControls showSwitch={false} /></details>
      </>}
    </section>
  );
}
