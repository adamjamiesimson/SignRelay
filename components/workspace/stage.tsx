"use client";

import { useState, type CSSProperties, type RefObject } from "react";
import { CameraOff, Eye, EyeOff, Pause, SwitchCamera } from "lucide-react";
import type { CameraPhase } from "@/lib/recognition-status";
import type { CalibrationState } from "./signs";

type Props = {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  camera: CameraPhase;
  cameraMessage: string;
  /** The camera went off by itself while the page was hidden. */
  pausedWhileAway: boolean;
  online: boolean;
  /** Everything this language needs is on this device. */
  ready: boolean;
  language: string;
  /** A camera on the back of a phone is not a mirror. */
  facing: "user" | "environment" | null;
  onSwitch: { label: string; run: () => void } | null;
  /** The introduction asks for the camera in its own panel. */
  guided: boolean;
  showPoints: boolean;
  onPoints: (show: boolean) => void;
  onStart: () => void;
  onStop: () => void;
  /** One piece of advice at a time, e.g. about light. */
  advice: string | null;
  recording: { state: CalibrationState; countdown: number; word: string };
  /** Dashed until head and shoulders are in view, then solid. */
  framing: "waiting" | "found" | null;
};

export function Stage({ videoRef, canvasRef, camera, cameraMessage, pausedWhileAway, online, ready, language, facing, onSwitch, guided, showPoints, onPoints, onStart, onStop, advice, recording, framing }: Props) {
  const [aspect, setAspect] = useState(4 / 3);
  const busy = camera === "requesting" || camera === "loading";
  const failed = camera === "denied" || camera === "error";
  const capturing = recording.state === "countdown" || recording.state === "recording" || recording.state === "saving";
  return (
    <div className="camera-stage" data-camera={camera} data-facing={facing ?? undefined} style={{ "--aspect": aspect } as CSSProperties}>
      <video ref={videoRef} muted playsInline aria-label={facing === "environment" ? "Live camera preview" : "Mirrored live camera preview"}
        onResize={event => { const { videoWidth: w, videoHeight: h } = event.currentTarget; if (w && h) setAspect(w / h); }}
        onLoadedMetadata={event => { const { videoWidth: w, videoHeight: h } = event.currentTarget; if (w && h) setAspect(w / h); }} />
      <canvas ref={canvasRef} aria-hidden="true" />

      {camera !== "active" && (
        <div className={`camera-placeholder ${camera}`}>
          {failed && <CameraOff aria-hidden="true" size={30} />}
          {busy && <span className="stage-pulse" aria-hidden="true" />}
          {camera !== "idle" && <h3>{camera === "loading" ? "Preparing hand tracking" : camera === "requesting" ? "Allow camera access" : camera === "denied" ? "The camera is blocked" : "Camera unavailable"}</h3>}
          {camera === "requesting" && <p>Your browser is asking. Choose Allow.</p>}
          {camera === "loading" && <p>{cameraMessage}</p>}
          {failed && !guided && <p>{cameraMessage}</p>}
          {camera === "denied" && !guided && <p>Open the camera or lock icon beside the address, allow the camera, then retry.</p>}
          {!online && !ready && (camera === "error" || camera === "idle") && <p>You are offline, and {language} is not on this device yet. Start it once with a connection.</p>}
          {guided && camera === "idle" && <p>Camera is off</p>}
          {!guided && camera === "idle" && <button type="button" className="button primary large" onClick={onStart}>Start camera</button>}
          {!guided && camera === "idle" && <p>{pausedWhileAway ? cameraMessage : "Video stays on this device."}</p>}
          {!guided && failed && <button type="button" className="button primary" onClick={onStart}>Retry camera</button>}
          {busy && <button type="button" className="button secondary small" onClick={onStop}>Cancel</button>}
        </div>
      )}

      {framing && camera === "active" && (
        <svg className="framing" data-state={framing} viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path d="M62 300c3-48 34-66 98-76l2-22c-17-14-26-38-26-66 0-42 24-70 64-70s64 28 64 70c0 28-9 52-26 66l2 22c64 10 95 28 98 76" />
        </svg>
      )}

      {capturing && (
        <div className={`calibration-capture ${recording.state}`} role="status" aria-live="assertive">
          {recording.state === "countdown" && <span key={recording.countdown}>{recording.countdown}</span>}
          <strong>{recording.state === "countdown" ? `Get ready: ${recording.word}` : recording.state === "recording" ? `Sign ${recording.word}` : "Saving example"}</strong>
        </div>
      )}

      {camera === "active" && !capturing && (
        <>
          <p className="stage-advice" aria-live="polite">{advice && <span key={advice}>{advice}</span>}</p>
          <div className="stage-controls">
            <button type="button" className="stage-button" onClick={() => onPoints(!showPoints)} aria-pressed={showPoints} title={showPoints ? "Hide tracking points" : "Show tracking points"}>
              {showPoints ? <Eye aria-hidden="true" size={20} /> : <EyeOff aria-hidden="true" size={20} />}<span className="sr-only">Tracking points</span>
            </button>
            {onSwitch && <button type="button" className="stage-button" onClick={onSwitch.run} title={onSwitch.label}><SwitchCamera aria-hidden="true" size={20} /><span className="sr-only">{onSwitch.label}</span></button>}
            <button type="button" className="stage-button" onClick={onStop} title="Pause camera"><Pause aria-hidden="true" size={20} /><span className="sr-only">Pause camera</span></button>
          </div>
        </>
      )}
    </div>
  );
}
