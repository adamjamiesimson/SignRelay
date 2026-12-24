"use client";

import { Search, Trash2 } from "lucide-react";
import type { AslVocabularyEntry } from "@/lib/model-adapters";

export type CalibrationState = "idle" | "countdown" | "recording" | "saving" | "saved" | "error";

type Props = {
  shortName: string;
  isAsl: boolean;
  /** In the introduction: naming and recording only. */
  compact: boolean;
  word: AslVocabularyEntry;
  counts: Map<string, number>;
  state: CalibrationState;
  message: string;
  cameraActive: boolean;
  input: string;
  search: string;
  showSearch: boolean;
  visible: AslVocabularyEntry[];
  total: number;
  onInput: (value: string) => void;
  onChoose: () => void;
  onRecord: () => void;
  onRemove: (gloss: string) => void;
  onSearch: (value: string) => void;
  onPick: (word: AslVocabularyEntry) => void;
};

/** Teach a personal sign: name it, then record it up to three times. */
export function SignsPanel(props: Props) {
  const { shortName, isAsl, compact, word, counts, state, message, cameraActive } = props;
  const examples = counts.get(word.gloss) ?? 0;
  const busy = state === "countdown" || state === "recording" || state === "saving";
  const taught = props.visible.filter(item => counts.get(item.gloss));
  const library = props.visible.filter(item => !counts.get(item.gloss));
  return (
    <section className="signs-panel calibration-panel" aria-labelledby="signs-title">
      <h2 id="signs-title" className="sr-only">My {shortName} signs</h2>
      <form className="sign-form" onSubmit={event => { event.preventDefault(); props.onChoose(); }}>
        <label htmlFor="personal-word">Teach a word</label>
        <div className="sign-input">
          <input id="personal-word" type="text" value={props.input} maxLength={48} autoComplete="off" onChange={event => props.onInput(event.target.value)} placeholder="A word or name" />
          <button type="submit" className="button secondary" disabled={!props.input.trim()}>Use this word</button>
        </div>
      </form>

      <div className="sign-current" data-unnamed={word.gloss === "PERSONAL_SIGN" || word.text === "Personal sign" || undefined}>
        <div>
          <strong>{word.text}</strong>
          <span className="example-meter"><span aria-hidden="true">{[0, 1, 2].map(i => <i key={i} className={i < examples ? "filled" : ""} />)}</span>{examples} of 3 recorded</span>
        </div>
        <div className="sign-actions">
          <button type="button" className="button primary" onClick={props.onRecord} disabled={busy}>{cameraActive ? "Record example" : "Start camera & record"}</button>
          {examples > 0 && <button type="button" className="icon-button" title="Delete this sign" aria-label={`Delete ${word.text}`} onClick={() => props.onRemove(word.gloss)}><Trash2 aria-hidden="true" size={19} /></button>}
        </div>
      </div>
      <p className={`calibration-message ${state}`} role="status">{message}</p>

      {!compact && taught.length > 0 && <SignList title="Your signs" words={taught} {...props} />}
      {!compact && (props.showSearch || library.length > 0) && (
        <div className="sign-library">
          {props.showSearch && (
            <label className="search-field">
              <Search aria-hidden="true" size={18} />
              <span className="sr-only">{isAsl ? "Search taught ASL signs" : `Search ${shortName} word ideas`}</span>
              <input type="search" value={props.search} onChange={event => props.onSearch(event.target.value)} placeholder={isAsl ? "Search your signs" : "Search word ideas"} />
            </label>
          )}
          {library.length > 0 ? <SignList title={isAsl ? "Your signs" : "Word ideas"} words={library} {...props} />
            : props.search && !taught.length && <p className="empty-state">No sign matches that search.</p>}
          {props.total > props.visible.length && <p className="field-hint">Showing {props.visible.length} of {props.total.toLocaleString("en")}. Search to find more.</p>}
        </div>
      )}
    </section>
  );
}

function SignList({ title, words, word, counts, onPick }: Props & { title: string; words: AslVocabularyEntry[] }) {
  return (
    <div className="sign-list">
      <h3>{title}</h3>
      <ul className="vocabulary-grid">
        {words.map(item => {
          const examples = counts.get(item.gloss) ?? 0;
          return <li key={item.gloss}><button type="button" aria-pressed={word.gloss === item.gloss} onClick={() => onPick(item)}>
            {item.text}{examples > 0 && <span className="sr-only">, {examples} of 3 recorded</span>}
          </button></li>;
        })}
      </ul>
    </div>
  );
}
