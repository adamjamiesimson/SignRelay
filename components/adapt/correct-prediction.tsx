"use client";

import { useId, useState } from "react";
import { SIGN_KIND_LABELS, type PersonalSign } from "@/lib/adapt/types";
import { LIMITS } from "@/lib/adapt/validate";
import type { QualityReport } from "@/lib/adapt/quality";
import { message, useAdapt, useObservation } from "./adapt-provider";
import { QualityFeedback } from "./quality-feedback";
import styles from "./adapt.module.css";

/**
 * Shows the latest result and lets the user correct it. Correcting only fixes the word
 * (`onCorrect`). Learning from it is a separate, explicit choice that is off by default.
 */
export function CorrectPrediction({ onCorrect, onAccept }: { onCorrect?: (text: string) => void; onAccept?: (text: string) => void }) {
  const { store, session, language } = useAdapt();
  const { observation, dismiss } = useObservation();
  const id = useId();
  const [editing, setEditing] = useState<number | null>(null);
  const [word, setWord] = useState("");
  const [learn, setLearn] = useState(false);
  const [report, setReport] = useState<QualityReport | null>(null);
  const [notice, setNotice] = useState("");
  const [undoable, setUndoable] = useState(false);
  const [busy, setBusy] = useState(false);
  const signs = store.signs({ language });

  if (!observation) return <section className={styles.panel}><h3>Latest sign</h3><p className={styles.muted} role="status">{notice || "Sign something to see the result here."}</p>
    {undoable && <UndoLearning onDone={text => { setUndoable(false); setNotice(text); }} />}</section>;

  const { decision } = observation.recognition;
  const open = editing === observation.at;
  const start = () => { setEditing(observation.at); setWord(""); setLearn(false); setReport(null); setNotice(""); setUndoable(false); };
  const confirm = async (accepted = false) => {
    if (!word.trim()) return;
    setBusy(true);
    try {
      // Match by what the user sees: a gesture called "Water" stays separate from the sign.
      const existing: PersonalSign | undefined = signs.find(sign => sign.text.toLocaleLowerCase() === word.trim().toLocaleLowerCase());
      if (learn && session) {
        if (!accepted) {
          const assessment = await session.assess(observation.clip, { signId: existing?.id, label: word, kind: existing?.kind ?? "established", movement: existing?.movement ?? "auto", takes: [] });
          if (assessment.report.issues.length) { setReport(assessment.report); return; }
        }
        const { sign } = await store.learn(existing ? { signId: existing.id } : { language, label: word, kind: "established" },
          [{ clip: observation.packed, embedding: observation.embedding, warnings: report?.issues.map(issue => issue.code) }], "correction", decision.choice?.text ?? null);
        setNotice(`Corrected to ${sign.text}. This example was added to your personal signs.`);
        setUndoable(true);
      } else {
        // For advice during this visit only: no recording is kept, and nothing is written.
        if (existing && decision.choice?.signId && decision.choice.signId !== existing.id) session?.noteConfusion({ meantId: existing.id, shownId: decision.choice.signId });
        setNotice(`Corrected to ${word.trim()}. Nothing was learned.`);
      }
      onCorrect?.(existing?.text ?? word.trim());
      setEditing(null); setReport(null);
      dismiss();
    } catch (error) { setNotice(message(error)); }
    finally { setBusy(false); }
  };

  return (
    <section className={styles.panel} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Latest sign</h3>
      <div className={styles.result} role="status">
        {decision.choice && decision.outcome === "suggest" ? <p className={styles.word}>{decision.choice.text}</p>
          : decision.outcome === "choose" ? <p className={styles.word}>{decision.alternatives.length ? "Which one did you mean?" : `Did you mean ${decision.choice?.text}?`}</p> : <p className={styles.word}>Not recognised</p>}
        {decision.choice?.kind && decision.outcome === "suggest" && <span className="tag">{SIGN_KIND_LABELS[decision.choice.kind]}</span>}
        <p className={styles.muted}>{decision.explanation}</p>
      </div>
      {!open && (
        <div className={styles.row}>
          {(decision.outcome === "choose" ? [decision.choice, ...decision.alternatives] : [decision.choice]).map(choice => choice && (
            <button key={`${choice.source}-${choice.label}-${choice.signId ?? ""}`} type="button" className="button secondary" onClick={() => { onAccept?.(choice.text); setNotice(`${choice.text} added.`); dismiss(); }}>
              {decision.outcome === "choose" ? choice.text : `Use ${choice.text}`}
            </button>
          ))}
          <button type="button" className="button ghost" onClick={start}>{decision.choice ? "Correct it" : "Tell SignRelay what it was"}</button>
        </div>
      )}
      {open && (
        <form className={styles.fields} onSubmit={event => { event.preventDefault(); void confirm(); }}>
          <label htmlFor={`${id}-word`}>What did you sign?
            <input id={`${id}-word`} list={`${id}-signs`} value={word} maxLength={LIMITS.label} autoComplete="off" autoFocus onChange={event => { setWord(event.target.value); setReport(null); }} />
            <datalist id={`${id}-signs`}>{[...new Set([...signs.map(sign => sign.text), ...decision.alternatives.map(item => item.text)])].map(text => <option key={text} value={text} />)}</datalist>
          </label>
          {store.settings.correctionLearning ? (
            <label className={styles.check}><input type="checkbox" checked={learn} onChange={event => { setLearn(event.target.checked); setReport(null); }} />
              Also learn from this example. Its hand and body points are saved in this browser.</label>
          ) : <p className={styles.muted}>Learning from corrections is off. You can turn it on in personal sign settings.</p>}
          {report && <QualityFeedback report={report} />}
          <div className={styles.row}>
            {report?.ok ? <button type="button" className="button primary" disabled={busy} onClick={() => void confirm(true)}>Learn it anyway</button>
              : !report && <button type="submit" className="button primary" disabled={busy || !word.trim()}>{learn ? "Correct and learn" : "Correct"}</button>}
            {report && <button type="button" className="button secondary" onClick={() => { setLearn(false); setReport(null); }}>Correct without learning</button>}
            <button type="button" className="button ghost" onClick={() => { setEditing(null); setReport(null); }}>Cancel</button>
          </div>
        </form>
      )}
      {notice && <p className={styles.status} role="status">{notice}</p>}
    </section>
  );
}

export function UndoLearning({ onDone }: { onDone?: (text: string) => void }) {
  const { store } = useAdapt();
  const last = store.history()[0];
  if (!last) return null;
  return <button type="button" className="button ghost small" onClick={() => {
    store.undoLastLearning().then(event => onDone?.(event ? `Undone: ${event.summary}.` : "Nothing to undo."), error => onDone?.(message(error)));
  }}>Undo last learning ({last.summary})</button>;
}
