import { Check, Copy, Pencil, Trash2, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function ProductStory({ onConfirm }: { onConfirm: () => void }) {
  const [text, setText] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const action = useRef<HTMLButtonElement>(null);
  const movingFocus = useRef(false);
  useEffect(() => {
    if (movingFocus.current) action.current?.focus({ preventScroll: true });
    movingFocus.current = false;
  }, [text, edit]);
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
    <div className="practice-word">
      <p>{text ? "Example transcript" : "Suggested word"}</p>
      {edit !== null ? (
        <form onSubmit={event => {
          event.preventDefault();
          if (!edit.trim()) return;
          movingFocus.current = true;
          setText(edit.trim());
          setEdit(null);
          setStatus("Example updated.");
        }}>
          <input aria-label="Example text" autoFocus value={edit} onChange={event => setEdit(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Escape") {
                event.stopPropagation();
                movingFocus.current = true;
                setEdit(null);
              }
            }} maxLength={80} />
          <button className="button primary" disabled={!edit.trim()} type="submit">Save edit</button>
        </form>
      ) : (
        <>
          <strong key={text}>{text || "Hello"}</strong>
          {text ? (
            <div className="practice-actions">
              <button type="button" ref={action} className="button primary" onClick={speak}><Volume2 size={17} aria-hidden="true" />Speak</button>
              <button type="button" className="button ghost" onClick={() => setEdit(text)}><Pencil size={16} aria-hidden="true" />Edit</button>
              <button type="button" className="button ghost" onClick={() => void copy()}><Copy size={16} aria-hidden="true" />Copy</button>
              <button type="button" className="button ghost" onClick={() => {
                movingFocus.current = true;
                setText("");
                setStatus("Word removed.");
              }}><Trash2 size={16} aria-hidden="true" />Remove</button>
            </div>
          ) : (
            <button ref={action} type="button" className="button primary" onClick={() => {
              movingFocus.current = true;
              setText("Hello");
              setStatus("Added to the example transcript.");
              onConfirm();
            }}><Check size={17} aria-hidden="true" />Add to transcript</button>
          )}
        </>
      )}
      <p role="status">{status}</p>
    </div>
  );
}
