"use client";

import { useId, useState, type ReactNode } from "react";
import { Pencil, Plus, RotateCcw } from "lucide-react";
import type { MotionTrace } from "@/lib/motion-trace";
import type { recognitionStatus } from "@/lib/recognition-status";
import type { QueuedWord, WordOption } from "@/lib/suggestion-queue";
import { RelayLine } from "../figure/relay-line";
import { RelayWord } from "../figure/word";

export type Note = { text: string; actions?: { label: string; run: () => void }[] };

type Props = {
  trace: MotionTrace;
  live: boolean;
  status: ReturnType<typeof recognitionStatus>;
  workerState: string;
  /** Words waiting for the person's decision, in signing order, and the one being decided on. */
  words: readonly QueuedWord[];
  current: QueuedWord | null;
  /** The introduction's labelled example, instead of a recognised word. */
  example: string | null;
  /** A guess while the sign is still being read. */
  tentative: string | null;
  /** The word just added, named briefly so the result is clear on small screens. */
  added: string | null;
  feedback: string;
  note: Note | null;
  unavailable: boolean;
  /** A complete sign without any match, which the person may name. */
  missed: boolean;
  /** Offered with a correction, only when the person allowed learning from corrections. */
  canLearn: boolean;
  /** Words to complete while typing. */
  knownWords: readonly string[];
  onAdd: () => void;
  onPick: (option: WordOption) => void;
  onDismiss: () => void;
  onSelect: (id: string) => void;
  onAddAll: () => void;
  onCorrect: (text: string, learn: boolean) => void;
  onRestart: () => void;
  /** The correction field is open. The page offers no new words while someone is typing. */
  correcting: boolean;
  onCorrecting: (open: boolean) => void;
};

/** A quick double press must not also decide the word that follows. */
const once = (run: () => void) => (event: { detail: number }) => { if (event.detail < 2) run(); };

/** Between the camera and the transcript: the movement line, one plain status,
 * and the decision that only the person signing can make. */
export function RelayStrip(props: Props) {
  const { status, words, current, example, tentative, feedback, note } = props;
  const suggestion = example ?? current?.text ?? null;
  const word = suggestion ?? tentative;
  const options = !example && current?.undecided && current.alternatives.length ? [current, ...current.alternatives] : null;
  const subject = current?.id ?? (props.missed ? "missed" : null);
  const correcting = props.correcting && !example && subject !== null;
  const several = words.length > 1 && !example;
  const deciding = options ? <span className="relay-options">{options.map((option, index) => (
    <button key={option.gloss + option.source} type="button" className="relay-option" aria-label={`Add to transcript: ${option.text}`} onClick={once(() => index ? props.onPick(option) : props.onAdd())}>
      <RelayWord state="suggested">{option.text}</RelayWord></button>))}</span>
    : word ? <RelayWord key={example ?? current?.id ?? word} state={suggestion ? "suggested" : "tentative"}>{word}</RelayWord> : null;
  const heading = example ? "Example only" : options ? "Which one did you sign?" : current?.undecided ? "Not sure. Is this right?" : suggestion ? "Is this right?"
    : tentative ? "Possible match, not confirmed" : props.added ? `Added ${props.added}` : props.missed ? "No match" : status.chip;
  return (
    <div className="relay-strip" data-suggestion={suggestion ? "" : undefined}>
      <RelayLine trace={props.trace} live={props.live} />
      <div className="relay-row" data-correcting={correcting || undefined}>
        <div className="relay-reading">
          {correcting ? <CorrectWord key={subject} options={current?.alternatives ?? []} known={props.knownWords} canLearn={props.canLearn}
            onCancel={() => props.onCorrecting(false)} onCorrect={props.onCorrect} /> : <>
            <div className="relay-heading">
              <p className={`recognition-state ${suggestion ? "processing" : status.tone}`} data-status={status.key} data-worker-state={props.workerState}>{heading}</p>
              {several && <button type="button" className="text-button" onClick={once(props.onAddAll)}>Add all {words.length}</button>}
              <p className="relay-note" role="status">{note?.text}{note?.actions?.map(action => <button key={action.label} type="button" className="text-button" onClick={action.run}>{action.label}</button>)}</p>
            </div>
            <div className="candidate-bar" data-length={!several && word && word.length > 16 ? "long" : undefined}>
              {several ? (
                <ol className="relay-words" aria-label="Words to review, in signing order">
                  {words.map(item => <li key={item.id} aria-current={item === current ? "true" : undefined}>{item === current ? deciding
                    : <button type="button" onClick={() => props.onSelect(item.id)} aria-label={`Review ${item.text}`}><RelayWord as="span" state="suggested">{item.text}{item.undecided && "?"}</RelayWord></button>}</li>)}
                </ol>
              ) : deciding ?? <strong className={feedback ? "feedback" : undefined}>{feedback || (props.missed ? "SignRelay did not recognise that sign" : status.detail)}</strong>}
            </div>
          </>}
        </div>
        {!correcting && suggestion && (
          <div className="relay-decision">
            <button type="button" className="button quiet" onClick={once(props.onDismiss)}>{options ? "None of these" : "Not this"}</button>
            {current && !example && <button type="button" className="icon-button" onClick={() => props.onCorrecting(true)} aria-label={`Change ${current.text}`} title="Change this word"><Pencil aria-hidden="true" size={20} /></button>}
            {!options && <button type="button" className="button primary" onClick={once(props.onAdd)} aria-label={`Add to transcript: ${suggestion}`} aria-keyshortcuts="Enter"><Plus aria-hidden="true" size={20} />Add</button>}
          </div>
        )}
        {!correcting && !suggestion && props.missed && <div className="relay-decision"><button type="button" className="button quiet" onClick={() => props.onCorrecting(true)}>Say what it was</button></div>}
        {props.unavailable && <button type="button" className="button secondary" onClick={props.onRestart}><RotateCcw aria-hidden="true" size={18} />Restart recognition</button>}
      </div>
    </div>
  );
}

function CorrectWord({ options, known, canLearn, onCorrect, onCancel }: { options: WordOption[]; known: readonly string[]; canLearn: boolean;
  onCorrect: (text: string, learn: boolean) => void; onCancel: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [learn, setLearn] = useState(false);
  return (
    <form className="relay-correct" onSubmit={event => { event.preventDefault(); if (text.trim()) onCorrect(text.trim(), canLearn && learn); }}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }}>
      <div className="relay-heading">
        <label htmlFor={`${id}-word`}>What did you sign?</label>
        {options.map(option => <button key={option.gloss + option.source} type="button" className="text-button" onClick={() => onCorrect(option.text, canLearn && learn)}>{option.text}</button>)}
      </div>
      <div className="relay-field">
        <input id={`${id}-word`} type="text" list={`${id}-known`} value={text} maxLength={48} autoComplete="off" autoFocus onChange={event => setText(event.target.value)} />
        <datalist id={`${id}-known`}>{known.map(word => <option key={word} value={word} />)}</datalist>
        <button type="submit" className="button primary" disabled={!text.trim()}>Add</button>
        <button type="button" className="button quiet" onClick={onCancel}>Cancel</button>
      </div>
      {canLearn && <label className="relay-learn"><input type="checkbox" checked={learn} onChange={event => setLearn(event.target.checked)} />Learn this movement too. Its hand and body points stay in this browser.</label>}
    </form>
  );
}

export function ResearchNote({ children }: { children: ReactNode }) {
  return (
    <div className="honesty-banner" role="note">
      <details>
        <summary><span><strong>Research preview.</strong> Check every result.</span> <span className="note-more">What this means</span></summary>
        <div className="note-body">{children}</div>
      </details>
    </div>
  );
}
