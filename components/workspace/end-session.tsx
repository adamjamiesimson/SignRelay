"use client";

import { useState } from "react";
import { Modal } from "../modal";

type Props = {
  open: boolean;
  onClose: () => void;
  words: number;
  privately: boolean;
  onEnd: (options: { save: boolean; everything: boolean }) => void;
};

/** Leaving a device that someone else may use next. */
export function EndSession({ open, onClose, ...content }: Props) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="end-title" describedBy="end-text" className="wide">
      <Choices onClose={onClose} {...content} />
    </Modal>
  );
}

function Choices({ onClose, words, privately, onEnd }: Omit<Props, "open">) {
  const [everything, setEverything] = useState(false);
  return (
    <div className="modal-body">
      <h2 id="end-title">End this session?</h2>
      <p id="end-text">The camera turns off{words ? ` and your ${words === 1 ? "word is" : `${words} words are`} deleted from this device` : ""}.{!privately && !everything && " Transcripts you saved, personal signs and settings stay."}</p>
      <label className="switch-row">
        <input type="checkbox" checked={everything} onChange={event => setEverything(event.target.checked)} />
        <span>Also delete everything SignRelay kept in this browser</span>
      </label>
      {everything && <p className="modal-note">Saved transcripts, personal signs, settings and offline downloads. This cannot be undone.</p>}
      <div className="modal-actions">
        <button type="button" className="button quiet" onClick={onClose}>Keep signing</button>
        {words > 0 && !privately && !everything && <button type="button" className="button secondary" onClick={() => onEnd({ save: true, everything: false })}>Save and end</button>}
        <button type="button" className={`button ${everything ? "danger" : "primary"}`} onClick={() => onEnd({ save: false, everything })}>{everything ? "Delete and end" : "End session"}</button>
      </div>
    </div>
  );
}
