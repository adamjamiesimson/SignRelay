"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdaptProvider, CorrectPrediction, DataControls, TeachSign, useAdapt, useEngineStatus, VocabularyManager } from "@/components/adapt";
import type { PersonalSign } from "@/lib/adapt/types";
import { AslV3Tracker } from "@/lib/asl-v3-tracker";
import { LANGUAGE_IDS, MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import type { VisionFrame } from "@/lib/vision-types";
import styles from "./page.module.css";

/** Development sandbox for SignRelay Adapt. Removed from public exports unless the feature is enabled. */
export default function AdaptLabPage() {
  const [language, setLanguage] = useState<LanguageId>("asl");
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div><Link href="/">SignRelay</Link><h1>Personal signs lab</h1></div>
        <label>Sign language
          <select value={language} onChange={event => setLanguage(event.target.value as LanguageId)}>
            {LANGUAGE_IDS.map(id => <option key={id} value={id}>{MODEL_ADAPTERS[id].shortName}</option>)}
          </select>
        </label>
      </header>
      <AdaptProvider language={language} fallback={<p role="status">Opening your saved signs…</p>}><Lab /></AdaptProvider>
    </main>
  );
}

type View = "teach" | "try" | "signs" | "settings";
const VIEWS: Record<View, string> = { teach: "Teach", try: "Try", signs: "My signs", settings: "Settings" };

function Lab() {
  const { store, session, language } = useAdapt();
  const status = useEngineStatus();
  const [view, setView] = useState<View>("teach");
  const [target, setTarget] = useState<{ sign?: PersonalSign; key: number }>({ key: 0 });
  const [phrase, setPhrase] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  // Read through a ref: the camera loop outlives language changes.
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const onFrame = useCallback((frame: VisionFrame) => sessionRef.current?.pushFrame(frame).reason ?? "hands", []);
  const onStop = useCallback(() => sessionRef.current?.reset(), []);
  const open = (next: View, sign?: PersonalSign) => { setView(next); setTarget(current => ({ sign, key: current.key + 1 })); };

  return (
    <div className={styles.grid}>
      <div className={styles.stage}>
        <Camera onFrame={onFrame} onStop={onStop} onReady={setReady} />
        <p className={styles.engine} role="status">
          {status.state === "off" ? "Personal matching is off. Turn it on in Settings." : status.state === "starting" ? "Loading the matching model…" : status.state === "failed" ? "Personal matching is not running." : status.network ? "Matching with the ASL V3.1 embedding." : "Matching with hand landmarks only."}
        </p>
        {phrase.length > 0 && <div className={styles.phrase}><p>{phrase.join(" ")}</p><button type="button" className="button ghost small" onClick={() => setPhrase([])}>Clear</button></div>}
      </div>
      <div>
        <nav className={styles.views} aria-label="Personal signs">
          {(Object.keys(VIEWS) as View[]).map(id => <button key={id} type="button" aria-current={view === id ? "page" : undefined} onClick={() => open(id)}>{VIEWS[id]}</button>)}
        </nav>
        {view === "teach" && <TeachSign key={`${language}-${target.key}`} sign={target.sign && store.sign(target.sign.id)} cameraReady={ready} onClose={() => open("signs")} />}
        {view === "try" && <CorrectPrediction key={language} onAccept={text => setPhrase(words => [...words, text])} onCorrect={text => setPhrase(words => [...words, text])} />}
        {view === "signs" && <VocabularyManager key={language} onAddExamples={sign => open("teach", sign)} />}
        {view === "settings" && <DataControls />}
      </div>
    </div>
  );
}

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const HINTS = { hands: "Bring your hands into view.", idle: "Ready. Raise your hands and sign.", moving: "Following your sign…", ready: "Got it." };

function Camera({ onFrame, onStop, onReady }: { onFrame: (frame: VisionFrame) => keyof typeof HINTS; onStop: () => void; onReady: (ready: boolean) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  const [hideVideo, setHideVideo] = useState(false);
  const [hint, setHint] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!on) return;
    const element = video.current!, abort = new AbortController();
    let stream: MediaStream | null = null, tracker: AslV3Tracker | null = null, handle = 0;
    const stop = (problem: string) => { setError(problem); setOn(false); };
    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot open a camera here.");
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      if (abort.signal.aborted) { stream.getTracks().forEach(track => track.stop()); return; }
      stream.getVideoTracks()[0].addEventListener("ended", () => stop("The camera was disconnected."), { once: true });
      element.srcObject = stream;
      await element.play();
      setHint("Loading hand tracking…");
      tracker = await AslV3Tracker.create({ signal: abort.signal,
        onFrame: frame => { draw(canvas.current, element, frame.aslV3Features); setHint(HINTS[onFrame(frame)]); },
        onError: (reason, fatal) => { if (fatal) stop(reason.message); } });
      if (abort.signal.aborted) { tracker.close(); return; }
      onReady(true);
      const tick = () => { tracker!.schedule(element, performance.now()); handle = requestAnimationFrame(tick); };
      tick();
    };
    run().catch(reason => { if (!abort.signal.aborted) stop(reason instanceof DOMException && reason.name === "NotAllowedError" ? "Camera access was refused. Allow it in your browser’s site settings." : `The camera could not start: ${(reason as Error).message}`); });
    const surface = canvas.current;
    return () => {
      abort.abort(); cancelAnimationFrame(handle); tracker?.close();
      stream?.getTracks().forEach(track => track.stop());
      element.srcObject = null;
      surface?.getContext("2d")?.clearRect(0, 0, surface.width, surface.height);
      onReady(false); onStop(); setHint("");
    };
  }, [on, onFrame, onStop, onReady]);

  return (
    <div>
      <div className={styles.camera}>
        <video ref={video} playsInline muted data-hidden={hideVideo} aria-label="Camera preview" />
        <canvas ref={canvas} aria-hidden="true" />
        {!on && <button type="button" className="button primary" onClick={() => { setError(""); setOn(true); }}>Start camera</button>}
      </div>
      <div className={styles.cameraRow}>
        <span role="status">{hint}</span>
        {on && <>
          <label><input type="checkbox" checked={hideVideo} onChange={event => setHideVideo(event.target.checked)} /> Show hand points only</label>
          <button type="button" className="button ghost small" onClick={() => setOn(false)}>Stop camera</button>
        </>}
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
  );
}

function draw(canvas: HTMLCanvasElement | null, video: HTMLVideoElement, features: Float32Array | undefined) {
  const context = canvas?.getContext("2d");
  if (!canvas || !context || !video.videoWidth) return;
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!features) return;
  const side = Math.max(canvas.width, canvas.height); // features are in units of the longer side
  const point = (index: number) => [features[index * 3] * side, features[index * 3 + 1] * side] as const;
  context.lineCap = "round";
  const line = (a: number, b: number) => {
    const [ax, ay] = point(a), [bx, by] = point(b);
    if (![ax, ay, bx, by].every(Number.isFinite)) return;
    context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by); context.stroke();
  };
  context.strokeStyle = "rgba(255,255,255,.55)"; context.lineWidth = side / 160;
  // Shoulders, elbows and wrists in the V3 pose order [0,2,5,7,8,9,10,11,12,13,14,15,16].
  for (const [a, b] of [[7, 8], [7, 9], [9, 11], [8, 10], [10, 12]]) line(42 + a, 42 + b);
  context.strokeStyle = "#fff"; context.lineWidth = side / 220;
  for (const hand of [0, 21]) for (const [a, b] of BONES) line(hand + a, hand + b);
}
