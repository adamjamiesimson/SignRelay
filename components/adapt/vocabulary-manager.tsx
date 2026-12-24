"use client";

import { useEffect, useId, useState } from "react";
import { unpackClip } from "@/lib/adapt/clip";
import type { Insights } from "@/lib/adapt/engine";
import type { ExampleNote } from "@/lib/adapt/guidance";
import { MODEL_ADAPTERS } from "@/lib/model-adapters";
import { SIGN_KIND_LABELS, SIGN_KINDS, type ExampleSource, type PersonalSign, type SignKind } from "@/lib/adapt/types";
import { LIMITS } from "@/lib/adapt/validate";
import { message, useAdapt } from "./adapt-provider";
import { ClipPreview } from "./clip-preview";
import { UndoLearning } from "./correct-prediction";
import styles from "./adapt.module.css";

const SOURCE_LABELS: Record<ExampleSource, string> = { teach: "Taught", correction: "From a correction", import: "Imported", legacy: "From your earlier signs" };

/** Review, edit and delete learned signs and their individual examples. */
export function VocabularyManager({ onAddExamples }: { onAddExamples?: (sign: PersonalSign) => void }) {
  const { store, session, language } = useAdapt();
  const [notes, setNotes] = useState<Map<string, ExampleNote>>(new Map());
  const [insights, setInsights] = useState<Insights>({ signs: [], confusions: [] });
  const revision = store.getRevision();
  useEffect(() => {
    let active = true;
    session?.review().then(found => { if (active) setNotes(new Map(found.map(note => [note.exampleId, note]))); }, () => { /* advice only */ });
    session?.insights().then(found => { if (active) setInsights(found); }, () => { /* advice only */ });
    return () => { active = false; };
  }, [session, revision]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const signs = store.signs({ language });
  const run = (task: Promise<unknown>, done: string) => { task.then(() => setNotice(done), error => setNotice(message(error))); };

  return (
    <section className={styles.panel}>
      <h3>Your {MODEL_ADAPTERS[language].shortName} signs</h3>
      {signs.length === 0 && <p className={styles.muted}>No personal signs yet. Teach one to get started.</p>}
      {insights.confusions.map(({ meant, shown, next, message: text }) => {
        const sign = store.sign(meant.signId);
        return (
          <div key={`${meant.signId}-${shown.signId}`} className={styles.guidance} data-next={next === "record" ? "more" : "enough"}>
            <p>{text}</p>
            {next === "record" && sign && onAddExamples && <button type="button" className="button secondary small" onClick={() => onAddExamples(sign)}>Record {sign.text} once more</button>}
          </div>
        );
      })}
      <ul className={styles.signs}>
        {signs.map(sign => {
          const examples = store.examples(sign.id), open = openId === sign.id, report = insights.signs.find(item => item.signId === sign.id), check = examples.some(example => notes.get(example.id)?.code !== undefined && notes.get(example.id)?.code !== "near-copy");
          return (
            <li key={sign.id}>
              <button type="button" className={styles.signRow} aria-expanded={open} onClick={() => setOpenId(open ? null : sign.id)}>
                <span>{sign.text}</span>
                <span className={styles.muted}>{SIGN_KIND_LABELS[sign.kind]} · {examples.length} {examples.length === 1 ? "example" : "examples"}{check ? " · Check one example" : report?.strength === "weak" && !report.sameAs ? " · Easily mixed up" : ""}</span>
              </button>
              {open && (
                <div className={styles.signBody}>
                  <EditSign key={sign.updatedAt} sign={sign} onSave={changes => run(store.editSign(sign.id, changes), "Changes saved.")} />
                  {report && <Report report={report} />}
                  <ul className={styles.takes}>
                    {examples.map((example, index) => (
                      <li key={example.id}>
                        {example.clip ? <ClipPreview clip={unpackClip(example.clip)} label={`Example ${index + 1}: recorded hand shape and path`} /> : <span />}
                        <div>
                          <strong>Example {index + 1}</strong>
                          <p className={styles.muted}>{SOURCE_LABELS[example.source]}, {new Date(example.createdAt).toLocaleDateString()}
                            {example.source === "correction" && (example.predicted ? `. SignRelay had read it as ${example.predicted}` : ". SignRelay had no match")}
                            {example.warnings.length > 0 && ". Kept despite a quality warning"}</p>
                          <Note note={notes.get(example.id)} />
                        </div>
                        <button type="button" className="button ghost small" onClick={() => run(store.deleteExample(example.id), "Example deleted.")}>Delete<span className="sr-only"> example {index + 1} of {sign.text}</span></button>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.row}>
                    {onAddExamples && <button type="button" className="button secondary small" onClick={() => onAddExamples(sign)}>Add examples</button>}
                    <button type="button" className="button danger small" onClick={() => {
                      if (window.confirm(`Delete ${sign.text} and its ${examples.length} examples? This cannot be undone.`)) run(store.deleteSign(sign.id), `${sign.text} deleted.`);
                    }}>Delete sign</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <UndoLearning onDone={setNotice} />
      <p className={styles.status} role="status">{notice}</p>
    </section>
  );
}

function Report({ report }: { report: Insights["signs"][number] }) {
  const text = report.sameAs ? `You sign this the same way as ${report.sameAs.text}. SignRelay can’t tell them apart, so it will offer both.`
    : report.strength === "weak" ? `Easily mixed up${report.rival ? ` with ${report.rival.text}` : " with other signs"}. ${report.record ? "One more example may help." : "SignRelay will ask when it isn’t sure."}`
      : report.record && report.strength !== "untested" ? "Your examples differ from each other. One more would help SignRelay learn how the sign varies." : null;
  return text && <p className={styles.guidance} data-next={report.record ? "more" : "enough"}>{text}</p>;
}

const NOTES: Record<ExampleNote["code"], (text?: string) => string> = {
  "near-copy": () => "Almost the same as another example. You can delete it without losing anything.",
  "looks-like-other": text => `Looks like ${text}. If this example is in the wrong place, delete it.`,
  "one-hand": () => "Only one hand was seen here, but both in your other examples. Record the sign once more, then delete this one.",
  unread: () => "SignRelay can only compare this example roughly. Record the sign again when you can, and keep this one until then.",
};

function Note({ note }: { note?: ExampleNote }) {
  if (!note) return null;
  return <p className={styles.guidance} data-next={note.code === "near-copy" ? "enough" : "more"}>{NOTES[note.code](note.text)}</p>;
}

function EditSign({ sign, onSave }: { sign: PersonalSign; onSave: (changes: { label: string; text: string; kind: SignKind }) => void }) {
  const id = useId();
  const [label, setLabel] = useState(sign.kind === "gesture" ? sign.label : sign.text);
  const [text, setText] = useState(sign.text);
  const [kind, setKind] = useState(sign.kind);
  return (
    <form className={styles.fields} onSubmit={event => { event.preventDefault(); onSave({ label, text: kind === "gesture" ? text : label, kind }); }}>
      <label htmlFor={`${id}-label`}>Word or name<input id={`${id}-label`} value={label} maxLength={LIMITS.label} onChange={event => setLabel(event.target.value)} /></label>
      <label htmlFor={`${id}-kind`}>What is it?
        <select id={`${id}-kind`} value={kind} onChange={event => setKind(event.target.value as SignKind)}>{SIGN_KINDS.map(value => <option key={value} value={value}>{SIGN_KIND_LABELS[value]}</option>)}</select>
      </label>
      {kind === "gesture" && <label htmlFor={`${id}-text`}>Phrase to write or speak<input id={`${id}-text`} value={text} maxLength={LIMITS.text} onChange={event => setText(event.target.value)} /></label>}
      <button type="submit" className="button secondary small">Save changes</button>
    </form>
  );
}
