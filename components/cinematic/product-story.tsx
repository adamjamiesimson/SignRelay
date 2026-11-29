import Image from "next/image";
import { AudioLines, Camera, Check, Copy, Pencil, ScanLine, Trash2, Volume2 } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { HeroPreview } from "../hero-preview";

const stages = [
  { title: "Camera", action: "Track the example", note: "In the workspace, choose Start camera and allow access before you sign." },
  { title: "Tracking", action: "Check the movement", note: "In live workspaces, hand, face and upper-body landmarks trace the movement." },
  { title: "Recognition", action: "Review a candidate", note: "A supported or signer-taught movement can produce a candidate. SignRelay may abstain when uncertain." },
  { title: "Transcript", action: "Add to transcript", note: "When review is required, check the candidate before adding it. This practice result is fixed." },
  { title: "Speech", action: "", note: "Edit, remove, copy or speak the resulting transcript." },
] as const;

const pulse = [9, 14, 20, 30, 21, 13, 24, 36, 25, 15, 20, 30, 19, 12, 8];

export function ProductStory({ active }: { active: boolean }) {
  const [stage, setStage] = useState(0);
  const [text, setText] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [showIllustration, setIllustration] = useState(false);
  const detail = stages[stage];
  const style = {
    "--device-yaw": `${Math.cos(stage * Math.PI * 0.69) * -23}deg`,
    "--device-pitch": `${7 + Math.sin(stage * 1.22) * 7}deg`,
    "--device-roll": `${Math.sin(stage * 0.91) * 3 - 4}deg`,
  } as CSSProperties;
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  function advance() {
    if (stage === 3) setText("Hello.");
    setStage(stage + 1);
    setStatus("");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Example copied.");
    } catch { setStatus("Select the example text to copy it."); }
  }
  function speak() {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") {
      setStatus("Speech is unavailable in this browser.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en";
    utterance.onstart = () => setStatus("Speaking the example.");
    utterance.onend = () => setStatus("Example spoken.");
    utterance.onerror = () => setStatus("This browser could not play speech.");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="tour-product" style={style}>
      <ol className="tour-pipeline" aria-label="Example translation stages">
        {stages.map(({ title }, i) => <li key={title}>
          <button type="button" aria-current={i === stage ? "step" : undefined} onClick={() => {
            setStage(i); setEdit(null); setStatus("");
          }}>{title}</button>
        </li>)}
      </ol>
      <figure className="cine-product-plate">
        <div className="cine-device-perspective">
          <div className="cine-device" aria-hidden="true">
            <div className="cine-device-back" /><div className="cine-device-rim" />
            <div className="cine-device-face">
              <div className="cine-device-toolbar"><i /><i /><i /><span>SignRelay</span></div>
              <div className="cine-device-screen" data-stage={stage}>
                <div className="cine-device-capture">
                  <Image src="/art/signing-study.webp" width={1152} height={768} alt="" unoptimized />
                  <Image className="cine-device-overlay" src="/art/signing-landmarks.webp" width={1152} height={768} alt="" unoptimized />
                  <span className="cine-device-corners" />
                </div>
                <div className="cine-device-decode"><ScanLine size={34} strokeWidth={1.2} /><span>Checking sequence</span><i /><i /><i /></div>
                <div className="cine-device-transcript">
                  <span>{stage === 3 ? "Example candidate" : "Example transcript"}</span>
                  <strong>{stage === 3 ? "Hello." : text || "—"}</strong>
                  <div className="cine-waveform">{pulse.map((height, i) => <i key={i} style={{ height }} />)}<AudioLines size={19} /></div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <figcaption><span>Illustrated ASL workspace</span><span>{detail.title}</span></figcaption>
      </figure>
      <div className="tour-demo-toolbar">
        <span className="sr-only" aria-live="polite">{stage === 3 ? "Example candidate: Hello." : stage === 4 && text ? `Example transcript: ${text}` : ""}</span>
        <p>{detail.note}</p>
        {stage < 4 && <button className="cine-primary" type="button" onClick={advance}>
          {stage === 0 ? <Camera aria-hidden="true" size={17}/> : <Check aria-hidden="true" size={17} />} {detail.action}
        </button>}
        {stage === 4 && (edit !== null
          ? <form onSubmit={event => { event.preventDefault(); setText(edit.trim()); setEdit(null); setStatus("Example updated."); }}>
            <label>Example text <input value={edit} onChange={event => setEdit(event.target.value)} maxLength={80} /></label>
            <button type="submit" className="button secondary">Save edit</button>
          </form>
          : <div className="tour-demo-actions">
            <button type="button" className="button secondary" onClick={() => setEdit(text)} disabled={!text}><Pencil size={16} aria-hidden="true" />Edit</button>
            <button type="button" className="button secondary" onClick={() => { setText(""); setStatus("Word removed."); }} disabled={!text}><Trash2 size={16} aria-hidden="true" />Remove</button>
            <button type="button" className="button secondary" onClick={() => void copy()} disabled={!text}><Copy size={16} aria-hidden="true" />Copy</button>
            <button type="button" className="button secondary" onClick={speak} disabled={!text}><Volume2 size={16} aria-hidden="true" />Speak</button>
            {!text && <button type="button" className="cine-quiet" onClick={() => { setStage(3); setStatus(""); }}>Review the example</button>}
          </div>)}
        <p role="status" className="tour-demo-status">{status}</p>
      </div>
      <details className="tour-extra" onToggle={event => setIllustration(event.currentTarget.open)}>
        <summary>Watch a longer transcript illustration</summary>
        {showIllustration && <HeroPreview motionAllowed={active} />}
      </details>
    </div>
  );
}
