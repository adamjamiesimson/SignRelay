"use client";

import { useEffect, useState } from "react";
import type { Observation } from "@/lib/adapt/session";
import type { PersonalSign } from "@/lib/adapt/types";
import { useAdapt } from "./adapt-provider";
import styles from "./adapt.module.css";

type Attempt = { hit: boolean; shown: string; at: number };

/** Try a saved sign with new recordings. Test takes are never learned. */
export function TestSign({ sign, cameraReady }: { sign: PersonalSign; cameraReady: boolean }) {
  const { session } = useAdapt();
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  useEffect(() => session?.onResult((observation: Observation) => {
    const { choice, alternatives } = observation.recognition.decision;
    const hit = choice?.signId === sign.id;
    const offered = alternatives.some(item => item.signId === sign.id);
    setAttempts(current => [...current.slice(-9), { hit, at: observation.at,
      shown: hit ? `Recognised as ${sign.text}` : offered ? `Offered ${sign.text} as one option` : choice ? `Read as ${choice.text}` : "No match" }]);
  }), [session, sign.id, sign.text]);
  const hits = attempts.filter(attempt => attempt.hit).length;
  return (
    <div className={styles.test}>
      <p role="status">{!cameraReady ? "Start the camera to test." : attempts.length ? `${hits} of ${attempts.length} recognised.` : `Sign ${sign.text} once, then lower your hands.`}</p>
      {attempts.length > 0 && <ol>{attempts.map(attempt => <li key={attempt.at} data-hit={attempt.hit}>{attempt.shown}</li>)}</ol>}
      {attempts.length >= 3 && hits / attempts.length < 0.67 && <p className={styles.muted}>This sign isn’t reliable yet. Add a few more examples, or check whether it looks like another sign you taught.</p>}
    </div>
  );
}
