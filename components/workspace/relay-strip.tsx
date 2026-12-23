"use client";

import type { ReactNode } from "react";
import { Plus, RotateCcw } from "lucide-react";
import type { MotionTrace } from "@/lib/motion-trace";
import type { recognitionStatus } from "@/lib/recognition-status";
import { RelayLine } from "../figure/relay-line";
import { RelayWord } from "../figure/word";

type Props = {
  trace: MotionTrace;
  live: boolean;
  status: ReturnType<typeof recognitionStatus>;
  workerState: string;
  /** A finished suggestion, waiting for the person's decision. */
  suggestion: string | null;
  /** A guess while the sign is still being read. */
  tentative: string | null;
  example?: boolean;
  /** The word just added, named briefly so the result is clear on small screens. */
  added: string | null;
  feedback: string;
  unavailable: boolean;
  onAdd: () => void;
  onDismiss: () => void;
  onRestart: () => void;
};

/** Between the camera and the transcript: the movement line, one plain status,
 * and the decision that only the person signing can make. */
export function RelayStrip(props: Props) {
  const { status, suggestion, tentative, feedback } = props;
  const word = suggestion ?? tentative;
  return (
    <div className="relay-strip" data-suggestion={suggestion ? "" : undefined}>
      <RelayLine trace={props.trace} live={props.live} />
      <div className="relay-row">
        <div className="relay-reading">
          <p className={`recognition-state ${status.tone}`} data-status={status.key} data-worker-state={props.workerState}>
            {props.example ? "Example only" : suggestion ? "Is this right?" : tentative ? "Possible match, not confirmed" : props.added ? `Added ${props.added}` : status.chip}
          </p>
          <div className="candidate-bar" data-length={word && word.length > 16 ? "long" : undefined}>
            {word ? <RelayWord key={word} state={suggestion ? "suggested" : "tentative"}>{word}</RelayWord> : <strong className={feedback ? "feedback" : undefined}>{feedback || status.detail}</strong>}
          </div>
        </div>
        {suggestion && (
          <div className="relay-decision">
            <button type="button" className="button quiet" onClick={props.onDismiss}>Not this</button>
            <button type="button" className="button primary" onClick={props.onAdd} aria-label={`Add to transcript: ${suggestion}`} aria-keyshortcuts="Enter"><Plus aria-hidden="true" size={20} />Add</button>
          </div>
        )}
        {props.unavailable && <button type="button" className="button secondary" onClick={props.onRestart}><RotateCcw aria-hidden="true" size={18} />Restart recognition</button>}
      </div>
    </div>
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
