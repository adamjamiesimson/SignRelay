"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdaptProvider, Camera, CorrectPrediction, TeachSign, useAdapt, useEngineStatus } from "@/components/adapt";
import type { Observation } from "@/lib/adapt/session";
import type { AdaptStore } from "@/lib/adapt/store";
import { CONSENT_ITEMS, CONSENT_VERSION, consentComplete, createExport, createPlan, deleteTrial, emptyRecord, FEEDBACK_QUESTIONS, loadRecord, openTrialStore, outcomeOf, saveRecord, STEPS, TRIAL_APPROVED, TRIAL_SIZE,
  type Feedback, type Outcome, type Prompt, type Round, type Step, type TrialRecord } from "@/lib/adapt/trial";
import type { PersonalSign } from "@/lib/adapt/types";
import type { VisionFrame } from "@/lib/vision-types";
import { PROVIDERS } from "@/lib/adapt/providers";
import { v31Tuning } from "@/lib/adapt/tuning-v31";
import { ParticipantInformation } from "./information";
import styles from "./trial.module.css";

const TITLES: Record<Step, string> = { information: "About this trial", consent: "Your agreement", before: "Part 1: everyday words", teach: `Part 2: teach ${TRIAL_SIZE.signs} signs`, after: "Part 3: mixed signs",
  correct: "Part 4: correct SignRelay", again: "Part 5: mixed signs again", feedback: "Your opinion", finish: "Finished" };
const ACTIVE: Step[] = ["before", "teach", "after", "correct", "again"];

/** The whole trial on one page. Nothing is stored before the participant agrees, and nothing is ever sent. */
export function Trial() {
  const [record, setRecord] = useState<TrialRecord | null>(null);
  const [problem, setProblem] = useState("");
  const storeRef = useRef<AdaptStore | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { const timer = window.setTimeout(() => setRecord(loadRecord(localStorage)), 0); return () => window.clearTimeout(timer); }, []);
  const update = useCallback((change: (record: TrialRecord) => TrialRecord) => setRecord(current => {
    const next = change(current ?? emptyRecord());
    try { saveRecord(localStorage, next); } catch { /* storage is full: carry on in memory */ }
    return next;
  }), []);
  const go = useCallback((step: Step) => { update(current => ({ ...current, step })); window.scrollTo(0, 0); heading.current?.focus(); }, [update]);
  const remove = async () => {
    if (!window.confirm("Stop the trial and delete everything it saved on this device?")) return;
    const store = storeRef.current; storeRef.current = null;
    setRecord(emptyRecord()); // takes the camera and matching down first
    try { const { complete } = await deleteTrial(localStorage, store ?? undefined); setProblem(complete ? "Everything was deleted." : "Something could not be deleted. Close other SignRelay tabs and try again."); }
    catch (error) { setProblem(error instanceof Error ? error.message : "Something could not be deleted. Try again."); }
  };
  if (!record) return null;
  const { step } = record, next = STEPS[STEPS.indexOf(step) + 1];

  return (
    <main className={styles.page}>
      {!TRIAL_APPROVED && <p className={styles.draft} role="note"><strong>Draft for review.</strong> This trial has not been approved. Don’t use it with participants.</p>}
      <header className={styles.header}>
        <p className={styles.muted}>Step {STEPS.indexOf(step) + 1} of {STEPS.length}</p>
        <h1 ref={heading} tabIndex={-1}>{TITLES[step]}</h1>
      </header>
      {problem && <p role="status" className="notice">{problem}</p>}
      {step === "information" && <div className={styles.text}><ParticipantInformation /><div className={styles.row}><button type="button" className="button primary" onClick={() => { setProblem(""); go("consent"); }}>Continue</button></div></div>}
      {step === "consent" && <ConsentForm onBack={() => go("information")} onAgree={() => update(() => ({ ...emptyRecord(), step: "before", consent: { version: CONSENT_VERSION, at: Date.now(), agreed: CONSENT_ITEMS.map(item => item.id) }, plan: createPlan(crypto.getRandomValues(new Uint32Array(1))[0]) }))} />}
      {ACTIVE.includes(step) && <AdaptProvider language="asl" open={openTrialStore} fallback={<p role="status">Preparing…</p>}><Exercises record={record} update={update} onNext={() => go(next)} storeRef={storeRef} /></AdaptProvider>}
      {step === "feedback" && <FeedbackForm onDone={feedback => { update(current => ({ ...current, feedback })); go("finish"); }} />}
      {step === "finish" && <Finish record={record} />}
      {step !== "information" && step !== "consent" && (
        <footer className={styles.footer}>
          <p className={styles.muted}>You can take a break or stop whenever you like.</p>
          <button type="button" className="button danger small" onClick={() => void remove()}>Stop and delete everything</button>
        </footer>
      )}
    </main>
  );
}

function ConsentForm({ onAgree, onBack }: { onAgree: () => void; onBack: () => void }) {
  const [agreed, setAgreed] = useState<string[]>([]);
  return (
    <form className={styles.text} onSubmit={event => { event.preventDefault(); if (consentComplete(agreed)) onAgree(); }}>
      <p>Tick each statement you agree with. If you don’t agree with all of them, you can close this page. Nothing has been saved.</p>
      {CONSENT_ITEMS.map(item => (
        <label key={item.id} className={styles.check}>
          <input type="checkbox" checked={agreed.includes(item.id)} onChange={event => setAgreed(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} />
          <span>{item.text}</span>
        </label>
      ))}
      <div className={styles.row}><button type="submit" className="button primary" disabled={!consentComplete(agreed)}>I agree. Start</button><button type="button" className="button ghost" onClick={onBack}>Back</button></div>
    </form>
  );
}

type Change = (change: (record: TrialRecord) => TrialRecord) => void;
/** Taught signs in the order they were taught, so that "sign 1" always means the same sign. */
const inOrder = (store: AdaptStore) => [...store.signs({ language: "asl" })].sort((a, b) => a.createdAt - b.createdAt);

function Exercises({ record, update, onNext, storeRef }: { record: TrialRecord; update: Change; onNext: () => void; storeRef: React.RefObject<AdaptStore | null> }) {
  const { store, session } = useAdapt(), status = useEngineStatus(), [ready, setReady] = useState(false), sessionRef = useRef(session), { step } = record;
  useEffect(() => { sessionRef.current = session; storeRef.current = store; }, [session, store, storeRef]);
  const onFrame = useCallback((frame: VisionFrame) => sessionRef.current?.pushFrame(frame).reason ?? "hands", []), onStop = useCallback(() => sessionRef.current?.reset(), []);
  return (
    <div className={styles.grid}>
      <div className={styles.panel}>
        <Camera onFrame={onFrame} onStop={onStop} onReady={setReady} />
        <p className={styles.muted} role="status">{status.state === "failed" || status.state === "ready" && !status.network ? "The recognition model did not load. Reload the page. Results without it would not count." : status.state !== "ready" ? "Loading the recognition model…" : "Your camera picture stays on this device."}</p>
      </div>
      {step === "teach" ? <Teach ready={ready} signs={inOrder(store)} onDone={() => { update(current => ({ ...current, teaching: inOrder(store).slice(0, TRIAL_SIZE.signs).map((sign, item) => ({ item, takes: store.examples(sign.id).length })) })); onNext(); }} />
        : step === "correct" ? <Correct update={update} onNext={onNext} />
          : <Recognition key={step} round={step as Round} record={record} update={update} ready={ready && status.network} signs={inOrder(store)} onDone={onNext} />}
    </div>
  );
}

function Teach({ ready, signs, onDone }: { ready: boolean; signs: PersonalSign[]; onDone: () => void }) {
  const [round, setRound] = useState(0), left = TRIAL_SIZE.signs - signs.length;
  return (
    <div className={styles.panel}>
      <p>Teach {TRIAL_SIZE.signs} signs of your own choice: name signs, signs from your community, or your way of signing a word. Please don’t teach your own name or anyone’s full name.</p>
      <p role="status">{left > 0 ? `${signs.length} of ${TRIAL_SIZE.signs} taught${signs.length ? `: ${signs.map(sign => sign.text).join(", ")}` : ""}.` : "You taught all the signs."}</p>
      {left > 0 ? <TeachSign key={round} cameraReady={ready} onClose={() => setRound(value => value + 1)} /> : <div className={styles.row}><button type="button" className="button primary" onClick={onDone}>Continue</button></div>}
    </div>
  );
}

const ask = (prompt: Prompt, signs: PersonalSign[], words: string[]) => prompt.kind === "taught" ? signs[prompt.item]?.text ?? "" : prompt.kind === "general" ? words[prompt.item] : "Any other sign";

function Recognition({ round, record, update, ready, signs, onDone }: { round: Round; record: TrialRecord; update: Change; ready: boolean; signs: PersonalSign[]; onDone: () => void }) {
  const { session } = useAdapt(), plan = record.plan!, prompts = plan.prompts.filter(prompt => prompt.round === round && (prompt.kind !== "taught" || prompt.item < signs.length));
  const done = new Set(record.results.map(result => result.prompt)), prompt = prompts.find(item => !done.has(item.id)), [answer, setAnswer] = useState<{ observation: Observation; ms: number } | null>(null), [repeats, setRepeats] = useState(0), waiting = useRef(false);
  useEffect(() => { waiting.current = ready && !!prompt && !answer; }, [ready, prompt, answer]);
  // Only the first complete sign after a prompt counts. Later movements are ignored until the next one.
  useEffect(() => session?.onResult(observation => { if (!waiting.current) return; waiting.current = false; setAnswer({ observation, ms: observation.took }); }), [session]);
  if (!prompt) return <div className={styles.panel}><p>That was the last one.</p><div className={styles.row}><button type="button" className="button primary" onClick={onDone}>Continue</button></div></div>;

  const { decision } = answer?.observation.recognition ?? {}, options = decision?.choice ? [decision.choice, ...decision.alternatives].map(item => item.text) : [];
  const keep = (outcome: Outcome) => {
    update(current => ({ ...current, results: [...current.results, { prompt: prompt.id, round, kind: prompt.kind, item: prompt.item, outcome, fromPersonal: decision?.choice?.source === "personal", ms: answer!.ms, repeats }] }));
    setAnswer(null); setRepeats(0); session?.forget();
  };
  const sign = signs[prompt.item], known = decision && prompt.kind !== "free" ? outcomeOf(decision, prompt.kind === "taught" ? { signId: sign.id, label: sign.label } : { label: plan.words[prompt.item] }) : null;
  return (
    <div className={styles.panel}>
      <p className={styles.muted}>{prompts.indexOf(prompt) + 1} of {prompts.length}</p>
      <div><p className={styles.muted}>Please sign</p><p className={styles.prompt}>{ask(prompt, signs, plan.words)}</p></div>
      {prompt.kind === "free" && <p>Choose any sign that you didn’t teach today. A different one each time, if you can.</p>}
      <p role="status">{!ready ? "Start the camera first." : !decision ? "Start with your hands lowered, sign once, then lower your hands." : !options.length ? "SignRelay had no answer." : decision.outcome === "suggest" ? `SignRelay read: ${options[0]}` : `SignRelay wasn’t sure: ${options.join(" or ")}?`}</p>
      {decision && (
        <div className={styles.row}>
          {known || !options.length ? <button type="button" className="button primary" onClick={() => keep(known ?? "nothing")}>Next</button> : <>
            <button type="button" className="button primary" onClick={() => keep(decision.outcome === "suggest" ? "right" : "offered")}>That includes my sign</button>
            <button type="button" className="button secondary" onClick={() => keep(decision.outcome === "suggest" ? "wrong" : "offered-wrong")}>That’s wrong</button></>}
          <button type="button" className="button ghost" onClick={() => { setAnswer(null); setRepeats(value => value + 1); }}>I made a mistake. Sign it again</button>
        </div>
      )}
      <div className={styles.row}><button type="button" className="button ghost small" onClick={onDone}>Skip the rest of this part</button></div>
    </div>
  );
}

function Correct({ update, onNext }: { update: Change; onNext: () => void }) {
  const { store } = useAdapt(), made = useRef(0), { correctionLearning } = store.settings;
  return (
    <div className={styles.panel}>
      <p>Sign any of the signs you taught. When SignRelay is wrong, correct it. Try this about five times.</p>
      <label className={styles.check}><input type="checkbox" checked={correctionLearning} onChange={event => { void store.updateSettings({ correctionLearning: event.target.checked }); }} />
        <span>Let me add corrections as examples. You are still asked each time.</span></label>
      <CorrectPrediction onCorrect={() => { made.current++; }} />
      <div className={styles.row}><button type="button" className="button primary" onClick={() => {
        const learned = store.history().filter(event => event.action === "correction").length;
        update(current => ({ ...current, corrections: { made: current.corrections.made + made.current, learned } })); onNext();
      }}>Continue</button></div>
    </div>
  );
}

function FeedbackForm({ onDone }: { onDone: (feedback: Feedback | null) => void }) {
  const [feedback, setFeedback] = useState<Feedback>({ scores: {}, comment: "", shareComment: false });
  return (
    <form className={styles.text} onSubmit={event => { event.preventDefault(); onDone(feedback); }}>
      <p>You can skip any question, or all of them.</p>
      {FEEDBACK_QUESTIONS.map(({ id, text }) => (
        <fieldset key={id} className={styles.scale}>
          <legend>{text}</legend>
          <div className={styles.row}><span className={styles.muted}>Disagree</span>{[1, 2, 3, 4, 5].map(value => <label key={value}><input type="radio" name={id} checked={feedback.scores[id] === value} onChange={() => setFeedback(current => ({ ...current, scores: { ...current.scores, [id]: value } }))} /> {value}</label>)}<span className={styles.muted}>Agree</span></div>
        </fieldset>
      ))}
      <label className={styles.comment}>Anything else? Please don’t write names.<textarea value={feedback.comment} maxLength={1000} onChange={event => setFeedback(current => ({ ...current, comment: event.target.value }))} /></label>
      <label className={styles.check}><input type="checkbox" checked={feedback.shareComment} onChange={event => setFeedback(current => ({ ...current, shareComment: event.target.checked }))} /><span>Include this comment in the results file.</span></label>
      <div className={styles.row}><button type="submit" className="button primary">Continue</button><button type="button" className="button ghost" onClick={() => onDone(null)}>Skip</button></div>
    </form>
  );
}

function Finish({ record }: { record: TrialRecord }) {
  const text = JSON.stringify(createExport(record, { model: PROVIDERS[0].model, decision: v31Tuning(PROVIDERS[0].model).version }), null, 2);
  const save = () => { const link = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "application/json" })); link.href = url; link.download = "signrelay-trial-totals.json"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return (
    <div className={styles.text}>
      <p>Thank you. Nothing has been sent. Below is everything the results file would contain. It has no video, no hand positions and none of your sign names.</p>
      <p>If you want to share it, save the file and give it to the person who invited you. If you don’t, delete everything.</p>
      <pre className={styles.file} tabIndex={0} aria-label="Results file">{text}</pre>
      <div className={styles.row}><button type="button" className="button primary" onClick={save}>Save results file</button></div>
    </div>
  );
}
