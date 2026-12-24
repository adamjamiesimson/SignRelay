"use client";

import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { Copy, Pencil, Square, Trash2, Undo2, Volume2, X } from "lucide-react";
import type { TranscriptEntry } from "@/lib/browser-storage";
import type { SpokenWord } from "@/lib/speech-queue";
import { RelayWord } from "../figure/word";

export const isExample = (entry: TranscriptEntry) => entry.id.startsWith("example-");

type Props = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  entries: TranscriptEntry[];
  editingId: string | null;
  selectedId: string | null;
  canUndo: boolean;
  autoSpeak: boolean;
  message: string;
  privately: boolean;
  /** Words an older version of SignRelay left on this device without asking. */
  earlier: { count: number; createdAt: number; onSave: () => void; onDelete: () => void } | null;
  storageMessage: string;
  onSelect: (id: string | null) => void;
  onEdit: (id: string) => void;
  onChange: (id: string, text: string) => void;
  onFinishEdit: (id: string, options?: { restoreFocus?: boolean; cancel?: boolean }) => void;
  onRemove: (entry: TranscriptEntry) => void;
  onUndo: () => void;
  /** The device is talking: someone who can't hear it needs to see it. */
  speaking: boolean;
  onSpeak: (words: SpokenWord[]) => void;
  onStop: () => void;
  onCopy: () => void;
  onClear: () => void;
  onAutoSpeak: (on: boolean) => void;
};

export function Transcript({ headingRef, entries, editingId, selectedId, canUndo, autoSpeak, message, privately, earlier, storageMessage,
  onSelect, onEdit, onChange, onFinishEdit, onRemove, onUndo, speaking, onSpeak, onStop, onCopy, onClear, onAutoSpeak }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const selected = entries.find(entry => entry.id === selectedId) ?? null;
  const count = entries.length;
  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight }); }, [count]);

  const wordButton = (id: string) => body.current?.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(id)}"] .word`);
  const onWordKey = (event: KeyboardEvent, entry: TranscriptEntry) => {
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); onRemove(entry); }
    if (event.key === "Escape" && selectedId) { event.preventDefault(); onSelect(null); }
  };

  return (
    <section className="transcript-panel" aria-labelledby="transcript-title">
      <h2 id="transcript-title" className="sr-only" ref={headingRef} tabIndex={-1}>Transcript</h2>
      {earlier && (
        <div className="notice compact earlier-words" role="note">
          <p>{earlier.count === 1 ? "A word" : `${earlier.count} words`} from <time dateTime={new Date(earlier.createdAt).toISOString()}>{new Date(earlier.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</time> {earlier.count === 1 ? "was" : "were"} left on this device.</p>
          <div className="sheet-actions">
            <button type="button" className="button secondary small" onClick={earlier.onSave}>Move to History</button>
            <button type="button" className="button quiet small" onClick={earlier.onDelete}>Delete</button>
          </div>
        </div>
      )}
      <div className="transcript-body" ref={body} data-length={count > 24 ? "long" : count > 9 ? "medium" : "short"}>
        {!count ? <p className="transcript-empty">Words you add appear here.</p> : (
          <ol className="transcript-list" aria-label="Your words" dir="auto">
            {entries.map(entry => (
              <li className="transcript-entry" key={entry.id} data-entry-id={entry.id}>
                {editingId === entry.id ? (
                  <input className="entry-editor" dir="auto" maxLength={500} value={entry.text} autoFocus size={Math.max(3, entry.text.length + 1)}
                    onChange={event => onChange(entry.id, event.target.value)}
                    onBlur={() => onFinishEdit(entry.id)}
                    onKeyDown={event => { if (event.key === "Enter" || event.key === "Escape") onFinishEdit(entry.id, { restoreFocus: true, cancel: event.key === "Escape" }); }}
                    aria-label={`Edit ${entry.text}`} />
                ) : (
                  <p><button type="button" className="word" aria-expanded={selectedId === entry.id} aria-controls="word-actions"
                    onKeyDown={event => onWordKey(event, entry)}
                    onClick={event => {
                      const next = selectedId === entry.id ? null : entry.id;
                      onSelect(next);
                      // Keyboard users continue straight into the actions.
                      if (next && event.detail === 0) window.setTimeout(() => document.querySelector<HTMLElement>("#word-actions button")?.focus(), 0);
                    }}><RelayWord as="span" state="added">{entry.text}</RelayWord></button></p>
                )}
                {isExample(entry) && <span className="entry-note">example</span>}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="transcript-toolbar">
        {selected && !editingId ? (
          <div className="word-actions" id="word-actions" role="toolbar" aria-label={`Actions for ${selected.text}`}
            onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); const id = selected.id; onSelect(null); wordButton(id)?.focus(); } }}>
            <button type="button" className="button secondary small" aria-label={`Edit ${selected.text}`} onClick={() => onEdit(selected.id)}><Pencil aria-hidden="true" size={16} />Edit</button>
            <button type="button" className="button secondary small" aria-label={`Say ${selected.text}`} onClick={() => onSpeak([selected])}><Volume2 aria-hidden="true" size={18} />Say</button>
            <button type="button" className="button secondary small" aria-label={`Remove ${selected.text}`} onClick={() => onRemove(selected)}><Trash2 aria-hidden="true" size={16} />Remove</button>
            <button type="button" className="icon-button" aria-label="Close word actions" onClick={() => { const id = selected.id; onSelect(null); wordButton(id)?.focus(); }}><X aria-hidden="true" size={20} /></button>
          </div>
        ) : (
          <div className="transcript-actions">
            <button type="button" className="button primary tool-voice" disabled={!count} onClick={() => onSpeak(entries)}><Volume2 aria-hidden="true" size={20} />Speak</button>
            <IconButton tool="voice" label="Stop" title="Stop speaking" disabled={!count && !speaking} onClick={onStop}><Square size={16} fill="currentColor" /></IconButton>
            <span className="toolbar-gap" />
            <IconButton tool="edit" label="Undo" title="Undo last change" disabled={!canUndo} onClick={onUndo}><Undo2 size={20} /></IconButton>
            <IconButton tool="keep" label="Copy" title="Copy transcript" disabled={!count} onClick={onCopy}><Copy size={19} /></IconButton>
            <button type="button" className="button quiet tool-keep" disabled={!count} onClick={onClear}>{privately ? "Clear" : <>Save &amp; clear</>}</button>
          </div>
        )}
        <div className="speech-controls tool-voice">
          <label className="switch-row prominent">
            <input type="checkbox" checked={autoSpeak} onChange={event => onAutoSpeak(event.target.checked)} />
            <span>Speak each word as I add it</span>
          </label>
          {/* Not a live region: a screen reader would talk over the words. */}
          {speaking && <span className="speaking"><Volume2 aria-hidden="true" size={18} />Speaking…</span>}
        </div>
        <p className="transcript-message" role="status">{message}</p>
        {storageMessage && <p className="transcript-message error" role="alert">{storageMessage}</p>}
      </div>
    </section>
  );
}

function IconButton({ tool, label, title, disabled, onClick, children }: { tool: string; label: string; title: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className={`icon-button tool-${tool}`} title={title} disabled={disabled} onClick={onClick}><span aria-hidden="true">{children}</span><span className="sr-only">{label}</span></button>;
}
