import { AudioLines, Copy, Pencil, Trash2, Volume2 } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

const pulse = [9, 14, 20, 30, 21, 13, 24, 36, 25, 15, 20, 30, 19, 12, 8];

export function ProductStory({ confirmed }: { confirmed: boolean }) {
  const stage = confirmed ? 4 : 3;
  const [text, setText] = useState("Hello.");
  const [edit, setEdit] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const style = {
    "--device-yaw": confirmed ? "0deg" : "-18deg",
    "--device-pitch": confirmed ? "0deg" : "9deg",
    "--device-roll": confirmed ? "0deg" : "-3deg",
  } as CSSProperties;
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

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
      <figure className="cine-product-plate">
        <div className="cine-device-perspective">
          <div className="cine-device" aria-hidden="true">
            <div className="cine-device-back" /><div className="cine-device-rim" />
            <div className="cine-device-face">
              <div className="cine-device-toolbar"><i /><i /><i /><span>SignRelay</span></div>
              <div className="cine-device-screen" data-stage={stage}>
                <div className="cine-device-transcript">
                  <span>{stage === 3 ? "Suggested word" : "Example transcript"}</span>
                  <strong>{stage === 3 ? "Hello." : text || "—"}</strong>
                  <div className="cine-waveform">{pulse.map((height, i) => <i key={i} style={{ height }} />)}<AudioLines size={19} /></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </figure>
      <div className="tour-demo-toolbar">
        <span className="sr-only" aria-live="polite">{stage === 3 ? "Example candidate: Hello." : stage === 4 && text ? `Example transcript: ${text}` : ""}</span>
        {confirmed && (edit !== null
          ? <form onSubmit={event => { event.preventDefault(); setText(edit.trim()); setEdit(null); setStatus("Example updated."); }}>
            <label>Example text <input autoFocus value={edit} onChange={event => setEdit(event.target.value)} maxLength={80} /></label>
            <button type="submit" className="button secondary">Save edit</button>
          </form>
          : <div className="tour-demo-actions">
            <button type="button" className="button secondary" onClick={() => setEdit(text)} disabled={!text}><Pencil size={16} aria-hidden="true" />Edit</button>
            <button type="button" className="button secondary" onClick={() => { setText(""); setStatus("Word removed."); }} disabled={!text}><Trash2 size={16} aria-hidden="true" />Remove</button>
            <button type="button" className="button secondary" onClick={() => void copy()} disabled={!text}><Copy size={16} aria-hidden="true" />Copy</button>
            <button type="button" className="button secondary" onClick={speak} disabled={!text}><Volume2 size={16} aria-hidden="true" />Speak</button>
            {!text && <button type="button" className="cine-quiet" onClick={() => { setText("Hello."); setStatus(""); }}>Restore example</button>}
          </div>)}
        <p role="status" className="tour-demo-status">{status}</p>
      </div>
    </div>
  );
}
