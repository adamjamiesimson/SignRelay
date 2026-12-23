"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { SpeechSettings } from "@/lib/browser-storage";
import { RECOGNITION_MODES, type RecognitionMode } from "@/lib/recognition-mode";
import { loadTheme, saveTheme, type Theme } from "@/lib/theme";

type Props = {
  open: boolean;
  onClose: () => void;
  settings: SpeechSettings;
  onChange: (changes: Partial<SpeechSettings>) => void;
  onTestVoice: () => void;
  camera: ReactNode;
  /** Only in builds with experiments. `active` differs from `mode` when the choice does not exist for this language. */
  recognition: { mode: RecognitionMode; active: RecognitionMode; language: string; onChange: (mode: RecognitionMode) => void } | null;
  about: ReactNode;
  privacyMessage: string;
  onClearData: () => void;
  onReplay: () => void;
  onHome: () => void;
};

/** Everything that is not needed while signing. The content stays mounted, so
 * diagnostics keep updating while the sheet is closed. */
export function SettingsSheet(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { open, onClose, settings, onChange } = props;
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    } else if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => { const timer = window.setTimeout(() => setTheme(loadTheme()), 0); return () => window.clearTimeout(timer); }, [open]);

  return (
    <dialog ref={ref} className="sheet" aria-labelledby="settings-title" onClose={() => { if (open) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close settings"><X aria-hidden="true" size={22} /></button>
        </header>

        <section aria-labelledby="settings-voice">
          <h3 id="settings-voice">Voice</h3>
          <label className="range-control"><span>Volume <output>{Math.round(settings.volume * 100)}%</output></span>
            <input type="range" min="0" max="1" step="0.05" value={settings.volume} onChange={event => onChange({ volume: Number(event.target.value) })} /></label>
          <label className="range-control"><span>Speed <output>{settings.rate.toFixed(2)}×</output></span>
            <input type="range" min="0.6" max="1.4" step="0.05" value={settings.rate} onChange={event => onChange({ rate: Number(event.target.value) })} /></label>
          <button type="button" className="button secondary small" onClick={props.onTestVoice}>Hear the voice</button>
          <p className="field-hint">Speech uses your device or browser voices. Some voices are online services that receive the text spoken.</p>
        </section>

        <section aria-labelledby="settings-camera">
          <h3 id="settings-camera">Camera</h3>
          <label className="switch-row">
            <input type="checkbox" checked={settings.showOverlay} onChange={event => onChange({ showOverlay: event.target.checked })} />
            <span>Show tracking points on my hands</span>
          </label>
          {props.camera}
        </section>

        {props.recognition && <RecognitionChoice {...props.recognition} />}

        <fieldset>
          <legend>Appearance</legend>
          <div className="segmented">
            {(["system", "light", "dark"] as const).map(value => (
              <label key={value}><input type="radio" name="theme" value={value} checked={theme === value} onChange={() => { setTheme(value); saveTheme(value); }} />
                <span>{value === "system" ? "Match device" : value === "light" ? "Light" : "Dark"}</span></label>
            ))}
          </div>
        </fieldset>

        <section aria-labelledby="settings-help">
          <h3 id="settings-help">Introduction and languages</h3>
          <div className="sheet-actions">
            <button type="button" className="button secondary small" onClick={props.onReplay}>Replay introduction</button>
            <button type="button" className="button secondary small" onClick={props.onHome}>Change language</button>
          </div>
        </section>

        <section className="privacy-disclosure" aria-labelledby="privacy-heading">
          <h3 id="privacy-heading">Your data</h3>
          <p>Camera frames are read on this device and discarded. Transcripts, settings and personal signs stay in this browser until you clear them.</p>
          <button type="button" className="button danger small" onClick={props.onClearData}>Clear local data</button>
          {props.privacyMessage && <p role="status" className="sheet-status">{props.privacyMessage}</p>}
        </section>

        <section aria-labelledby="settings-about">
          <h3 id="settings-about">About this recogniser</h3>
          {props.about}
          <p className="sheet-links"><Link href="/how-it-works">How it works</Link><Link href="/models">Models and credits</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></p>
        </section>
      </div>
    </dialog>
  );
}

function RecognitionChoice({ mode, active, language, onChange }: NonNullable<Props["recognition"]>) {
  return (
    <fieldset className="recognition-choice">
      <legend>Recognition <span className="tag">Experimental</span></legend>
      <p className="field-hint">Try one at a time. You always confirm each word, and Standard brings everything back as it was.</p>
      {RECOGNITION_MODES.map(({ id, name, note, aslOnly }) => (
        <label key={id}>
          <input type="radio" name="recognition" value={id} checked={mode === id} onChange={() => onChange(id)} aria-describedby={`recognition-${id}`} />
          <span><strong>{name}</strong><span id={`recognition-${id}`}>{note}{aslOnly && " ASL only."}</span></span>
        </label>
      ))}
      {active !== mode && <p className="field-hint" role="status">Not available for {language}, so Standard is running.</p>}
    </fieldset>
  );
}
