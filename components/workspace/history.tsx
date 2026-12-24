import type { TranscriptSession } from "@/lib/browser-storage";
import { MODEL_ADAPTERS } from "@/lib/model-adapters";

export function HistoryPanel({ history, privately }: { history: TranscriptSession[]; privately: boolean }) {
  return (
    <section className="history-panel" aria-labelledby="history-title">
      <h2 id="history-title" className="sr-only">Saved transcripts</h2>
      {privately ? <p className="transcript-empty">History is hidden in a private session.</p> : !history.length ? <p className="transcript-empty">Save &amp; clear keeps your last eight transcripts here, on this device.</p> : (
        <ol className="history-list">
          {history.map(session => (
            <li key={session.id}>
              <p dir="auto">{session.entries.map(entry => entry.text).join(" ")}</p>
              <span>{MODEL_ADAPTERS[session.language].shortName}, <time dateTime={new Date(session.createdAt).toISOString()}>{new Date(session.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
