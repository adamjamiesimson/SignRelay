"use client";

import { useEffect, useId, useRef, useState } from "react";
import { unpackClip, packClip, type LandmarkClip, type PackedClip } from "@/lib/adapt/clip";
import type { Guidance } from "@/lib/adapt/guidance";
import type { QualityReport } from "@/lib/adapt/quality";
import { MOVEMENT_LABELS, type Embedding, type Seen } from "@/lib/adapt/session";
import { SIGN_KIND_LABELS, SIGN_KINDS, type Movement, type PersonalSign, type SignKind } from "@/lib/adapt/types";
import { LIMITS } from "@/lib/adapt/validate";
import { message, useAdapt } from "./adapt-provider";
import { ClipPreview } from "./clip-preview";
import { QualityFeedback } from "./quality-feedback";
import { TestSign } from "./test-sign";
import styles from "./adapt.module.css";

type Take = { id: number; packed: PackedClip; embedding: Embedding | null; report: QualityReport; included: boolean };
/** Used only when signs are compared by landmarks, where there is no measured basis for advice. */
const USUAL_TAKES = 3;

/**
 * Guided teaching: name the sign, record takes, fix weak ones, save, then test with a new take.
 * Nothing is stored before Save. Pass `sign` to add examples to an existing sign.
 */
export function TeachSign({ sign, cameraReady, onClose }: { sign?: PersonalSign; cameraReady: boolean; onClose?: () => void }) {
  const { store, session, language } = useAdapt();
  const id = useId();
  const [label, setLabel] = useState(sign?.text ?? "");
  const [phrase, setPhrase] = useState("");
  const [kind, setKind] = useState<SignKind>(sign?.kind ?? "established");
  const [movement, setMovement] = useState<Movement>(sign?.movement ?? "auto");
  const [recording, setRecording] = useState(false);
  const [checking, setChecking] = useState(false);
  const [takes, setTakes] = useState<Take[]>([]);
  const [notice, setNotice] = useState("");
  const [saved, setSaved] = useState<PersonalSign | null>(null);
  const [saving, setSaving] = useState(false);
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const takesRef = useRef<Take[]>([]);
  const nextTake = useRef(1);
  const update = (next: Take[]) => { takesRef.current = next; setTakes(next); };
  const included = takes.filter(take => take.included);

  useEffect(() => {
    if (!session || !recording || !cameraReady) return;
    let queue = Promise.resolve();
    let active = true;
    const assess = async (clip: LandmarkClip, seen: Seen) => {
      setChecking(true);
      try {
        const { report, embedding } = await session.assess(clip, { signId: sign?.id, label, kind, movement,
          takes: takesRef.current.filter(take => take.included).map(take => ({ clip: take.packed, embedding: take.embedding })) }, true, seen);
        if (!active) return;
        const take: Take = { id: nextTake.current++, packed: packClip(clip), embedding, report, included: !report.issues.length };
        update([...takesRef.current, take]);
        setNotice(take.included ? `Take ${take.id} is good.` : `Take ${take.id} needs a look.`);
      } catch (error) { if (active) setNotice(message(error)); }
      finally { setChecking(false); }
    };
    // One at a time, so each take is compared with the ones accepted before it.
    const stop = session.captureTakes((clip, seen) => { queue = queue.then(() => assess(clip, seen)); });
    return () => { active = false; stop(); };
  }, [session, recording, cameraReady, sign?.id, label, kind, movement]);

  // Advice follows what is actually included, so discarding or restoring a take updates it.
  useEffect(() => {
    if (!session || !label.trim()) return;
    let active = true;
    const chosen = takes.filter(take => take.included);
    session.guide({ signId: sign?.id, label, kind, movement, takes: chosen.map(take => ({ clip: take.packed, embedding: take.embedding })), names: chosen.map(take => `Take ${take.id}`) })
      .then(next => { if (active) setGuidance(next); }, () => { if (active) setGuidance(null); });
    return () => { active = false; };
  }, [session, takes, sign?.id, label, kind, movement]);

  const save = async () => {
    setSaving(true);
    setRecording(false);
    try {
      const recordings = included.map(take => ({ clip: take.packed, embedding: take.embedding, warnings: take.report.issues.map(issue => issue.code) }));
      const result = await store.learn(sign ? { signId: sign.id } : { language, label, text: kind === "gesture" && phrase.trim() ? phrase : undefined, kind, movement }, recordings, "teach");
      setSaved(result.sign);
      update([]);
      setNotice("");
    } catch (error) { setNotice(message(error)); }
    finally { setSaving(false); }
  };

  if (saved) return (
    <section className={styles.panel} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{saved.text} is saved</h3>
      <p className={styles.muted}>It has {store.examples(saved.id).length} examples, stored in this browser. Now try it with a new take. If it isn’t recognised reliably, add more examples.</p>
      <TestSign sign={saved} cameraReady={cameraReady} />
      <div className={styles.row}>
        <button type="button" className="button secondary" onClick={() => { setSaved(null); if (!sign) { setLabel(""); setPhrase(""); } }}>{sign ? "Add more examples" : "Teach another sign"}</button>
        {onClose && <button type="button" className="button ghost" onClick={onClose}>Done</button>}
      </div>
    </section>
  );

  const named = label.trim().length > 0;
  return (
    <section className={styles.panel} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{sign ? `Add examples of ${sign.text}` : "Teach a sign"}</h3>
      {!sign && (
        <fieldset className={styles.fields} disabled={recording || takes.length > 0}>
          <legend className="sr-only">About this sign</legend>
          <label htmlFor={`${id}-label`}>Word or name
            <input id={`${id}-label`} value={label} maxLength={LIMITS.label} autoComplete="off" onChange={event => setLabel(event.target.value)} placeholder="e.g. Water, Adam" />
          </label>
          <label htmlFor={`${id}-kind`}>What is it?
            <select id={`${id}-kind`} value={kind} onChange={event => setKind(event.target.value as SignKind)}>
              {SIGN_KINDS.map(value => <option key={value} value={value}>{SIGN_KIND_LABELS[value]}</option>)}
            </select>
          </label>
          {kind === "gesture" && (
            <label htmlFor={`${id}-phrase`}>Phrase to write or speak (optional)
              <input id={`${id}-phrase`} value={phrase} maxLength={LIMITS.text} autoComplete="off" onChange={event => setPhrase(event.target.value)} placeholder="e.g. Please give me a minute" />
              <span className={styles.muted}>Your own gestures are always labelled as gestures, not as sign language.</span>
            </label>
          )}
          <label htmlFor={`${id}-movement`}>Movement
            <select id={`${id}-movement`} value={movement} onChange={event => setMovement(event.target.value as Movement)}>
              {(Object.keys(MOVEMENT_LABELS) as Movement[]).map(value => <option key={value} value={value}>{MOVEMENT_LABELS[value]}</option>)}
            </select>
          </label>
        </fieldset>
      )}
      <p className={styles.muted}>Start with your hands lowered, sign once at your normal speed, then lower your hands. Repeat for each take. Two takes are enough for some signs. SignRelay tells you when another would help.</p>
      <div className={styles.row}>
        <button type="button" className={`button ${recording ? "danger" : "primary"}`} disabled={!cameraReady || !named || saving} onClick={() => { setNotice(""); setRecording(!recording); }}>
          {recording ? "Stop recording" : takes.length ? "Record more takes" : "Start recording"}
        </button>
        {!cameraReady && <span className={styles.muted}>Start the camera first.</span>}
      </div>
      <p className={styles.status} role="status">
        {checking ? "Checking that take…" : notice || (recording ? "Recording. Sign when you’re ready." : "")}
      </p>
      {included.length > 0 && !saving && (
        <p className={styles.guidance} data-next={guidance?.next ?? (included.length < USUAL_TAKES ? "more" : "enough")} role="status">
          {guidance?.message ?? (included.length < USUAL_TAKES ? "Record another take. Three is a good start." : "That’s a good start. Save it, then try it.")}
        </p>
      )}
      {included.length > 0 && !saving && !guidance?.question && guidance?.affects?.[0] && (
        <p className={styles.guidance} data-next="more" role="status">Saving this would make {guidance.affects[0].text} harder to recognise. Check that you signed {label.trim()} and not {guidance.affects[0].text}.</p>
      )}
      {takes.length > 0 && (
        <ol className={styles.takes}>
          {takes.map(take => (
            <li key={take.id} data-included={take.included}>
              <ClipPreview clip={unpackClip(take.packed)} label={`Take ${take.id}: recorded hand shape and path`} />
              <div>
                <strong>Take {take.id}</strong>
                <QualityFeedback report={take.report} />
                {take.report.ok && take.report.issues.length > 0 && (
                  <label className={styles.check}>
                    <input type="checkbox" checked={take.included} onChange={event => update(takes.map(item => item.id === take.id ? { ...item, included: event.target.checked } : item))} />
                    Use it anyway
                  </label>
                )}
              </div>
              <button type="button" className="button ghost small" onClick={() => update(takes.filter(item => item.id !== take.id))}>Discard<span className="sr-only"> take {take.id}</span></button>
            </li>
          ))}
        </ol>
      )}
      <div className={styles.row}>
        <button type="button" className="button primary" disabled={!included.length || saving || checking} onClick={() => void save()}>
          Save {included.length === 1 ? "1 example" : `${included.length} examples`}
        </button>
        {onClose && <button type="button" className="button ghost" onClick={onClose}>Cancel</button>}
      </div>
    </section>
  );
}
