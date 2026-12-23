"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, Hand, MessageSquareText, Volume2 } from "lucide-react";
import type { TranscriptEntry } from "@/lib/browser-storage";
import { SIGNS, type SignName } from "@/lib/hand-figure";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { MotionTrace } from "@/lib/motion-trace";
import { PRACTICE, guideSteps, sameWord, type GuideProgress, type GuideStep, type Purpose } from "@/lib/onboarding";
import type { CameraPhase, StatusKey } from "@/lib/recognition-status";
import { RelayLine } from "../figure/relay-line";
import { SigningHand, type DemoPhase } from "../figure/signing-hand";
import { RelayWord } from "../figure/word";
import { isExample } from "./transcript";

export const practiceSign = (word: string): SignName | null =>
  (Object.keys(SIGNS) as SignName[]).find(name => sameWord(SIGNS[name].text, word)) ?? null;

type Props = {
  progress: GuideProgress;
  language: LanguageId;
  resumed: boolean;
  camera: CameraPhase;
  cameraMessage: string;
  bodyInView: boolean;
  handsInView: boolean;
  dark: boolean;
  status: StatusKey;
  suggestion: string | null;
  entries: TranscriptEntry[];
  practiceWord: string;
  onPracticeWord: (word: string) => void;
  onPurpose: (purpose: Purpose) => void;
  onNext: () => void;
  onBack: () => void;
  onRestart: () => void;
  onCamera: () => void;
  onWithoutCamera: () => void;
  picker: ReactNode;
  transcript: ReactNode;
  signs: ReactNode;
};

const PURPOSES: { id: Purpose; icon: typeof Hand; title: string; text: string }[] = [
  { id: "read", icon: MessageSquareText, title: "Show words on screen", text: "The other person reads your transcript." },
  { id: "speak", icon: Volume2, title: "Say words aloud", text: "Each word is spoken as you add it." },
  { id: "teach", icon: Hand, title: "Teach my own signs", text: "Record names and signs that are yours." },
];

/** The introduction, beside the real camera and the real transcript. Nothing in
 * it is simulated without saying so, and every step has a way onward. */
export function Guide(props: Props) {
  const { progress, language, camera } = props;
  const steps = guideSteps(language, progress.withoutCamera);
  const index = Math.max(0, steps.indexOf(progress.step));
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const needsCamera = !progress.withoutCamera && camera !== "active" && (progress.step === "position" || progress.step === "hands" || progress.step === "practice");
  const step: GuideStep = needsCamera ? "camera" : progress.step;
  useEffect(() => {
    // The stage and panel changed: move reading and keyboard focus with them.
    if (first.current) { first.current = false; if (progress.step === "intro") return; }
    heading.current?.focus({ preventScroll: false });
  }, [step, progress.step]);

  return (
    <section className="guide" data-step={step} aria-labelledby="guide-title">
      <div className="guide-progress">
        <span className="guide-line" aria-hidden="true"><i style={{ scale: `${(index + 1) / steps.length} 1` }} /></span>
        <span>{index + 1} of {steps.length}</span>
      </div>
      <GuideBody key={step} {...props} step={step} headingRef={heading} lost={needsCamera} index={index} />
    </section>
  );
}

function GuideBody(props: Props & { step: GuideStep; headingRef: React.RefObject<HTMLHeadingElement | null>; lost: boolean; index: number }) {
  const { step, progress, language, camera, headingRef } = props;
  const model = MODEL_ADAPTERS[language];
  const title = (text: string) => <h2 id="guide-title" ref={headingRef} tabIndex={-1}>{text}</h2>;
  const next = (label = "Continue", disabled = false, kind = "primary") => <button type="button" className={`button ${kind}`} onClick={props.onNext} disabled={disabled}>{label}</button>;
  const frame = (content: ReactNode, actions: ReactNode) => (
    <>
      <div className="guide-body">{content}</div>
      <div className="guide-actions">
        {props.index > 0 && <button type="button" className="button quiet guide-back" onClick={props.onBack}><ArrowLeft aria-hidden="true" size={18} />Back</button>}
        {actions}
      </div>
    </>
  );

  switch (step) {
    case "intro": return frame(<>
      {title("You sign. It suggests. You decide.")}
      <p className="lead">SignRelay reads one sign at a time and suggests a word. Nothing joins your sentence until you add it.</p>
      <p>This introduction uses the real thing. It takes about two minutes, and you can stop and come back.</p>
    </>, next("Begin"));

    case "purpose": return frame(<>
      {title("What would you like it to do?")}
      <div className="guide-options" role="radiogroup" aria-label="How you want to communicate">
        {PURPOSES.map(({ id, icon: Icon, title: name, text }) => (
          <label key={id}>
            <input type="radio" name="purpose" value={id} checked={progress.purpose === id} onChange={() => props.onPurpose(id)} />
            <Icon aria-hidden="true" size={24} />
            <span><strong>{name}</strong><small>{text}</small></span>
          </label>
        ))}
      </div>
      <p className="field-hint">All three stay available. This only sets where you start.</p>
    </>, next("Continue", !progress.purpose));

    case "language": return frame(<>
      {props.resumed && <p className="guide-resumed">Welcome back. Your place was kept. <button type="button" className="text-action" onClick={props.onRestart}>Start again</button></p>}
      {title("Which language do you sign?")}
      {props.picker}
    </>, next(`Continue with ${model.shortName}`));

    case "clip": return frame(<>
      {title(`${model.shortName} works one clip at a time`)}
      <p className="lead">You press a button, sign one word, and wait while this device works it out.</p>
      <ul className="guide-facts">
        <li>The first start downloads {language === "rsl" ? "141 MB" : "97 MB"}, so use Wi-Fi if you can.</li>
        <li>Video is read here and discarded. It is never uploaded.</li>
        <li>Results are suggestions and are not added to a transcript.</li>
      </ul>
    </>, next(`Open ${model.shortName}`));

    case "camera": {
      const waiting = camera === "requesting" || camera === "loading";
      const failed = camera === "denied" || camera === "error";
      return frame(<>
        {props.resumed && <p className="guide-resumed">Welcome back. Your place was kept. <button type="button" className="text-action" onClick={props.onRestart}>Start again</button></p>}
        {title(props.lost ? "The camera is off" : "Let it see your hands")}
        <div aria-live="polite">
          {camera === "requesting" && <p className="guide-note">Your browser is asking for permission. Choose Allow.</p>}
          {camera === "loading" && <p className="guide-note">Getting hand tracking ready. The first time takes a little longer.</p>}
          {failed && <p className="guide-note warn">{props.cameraMessage} {camera === "denied" && "To allow it, open the camera or lock icon beside the address, then try again."}</p>}
        </div>
        <ul className="guide-facts">
          <li>Video is read on this device. It is never uploaded.</li>
          <li>Nothing is recorded.</li>
          <li>You can pause the camera at any time.</li>
        </ul>
      </>, <>
        <button type="button" className="button quiet" onClick={props.onWithoutCamera}>Continue without camera</button>
        <button type="button" className="button primary" onClick={props.onCamera} disabled={waiting}>{waiting ? "Starting…" : failed ? "Try again" : "Turn on camera"}</button>
      </>);
    }

    case "position": {
      const ready = props.bodyInView && !props.dark;
      return frame(<>
        {title("Sit where it can see you")}
        <p className="lead">Fit your head and shoulders inside the outline, with room to move your hands.</p>
        <ul className="guide-checks">
          <Condition met={props.bodyInView} yes="Head and shoulders in view" no="Looking for head and shoulders" />
          <Condition met={!props.dark} yes="Enough light" no="It is dark. Face a window or lamp." />
        </ul>
      </>, next(ready ? "Continue" : "Continue anyway"));
    }

    case "hands": return <Hands {...props} frame={frame} title={title} next={next} />;
    case "practice": return <Practice {...props} frame={frame} title={title} next={next} />;

    case "transcript": {
      const examples = props.entries.some(isExample);
      return frame(<>
        {title("You have the last word")}
        <p>{props.entries.length ? "Select a word to change it, hear it or take it out. Undo brings it back." : "Everything was removed. Undo brings words back."}</p>
        {examples && <p className="field-hint">Words marked “example” are here to practise on. They disappear when you finish.</p>}
        {props.transcript}
      </>, next());
    }

    case "voice": return frame(<>
      {title("Let it speak for you")}
      <p>Speak reads the whole line. Turn on the switch to hear each word as you add it.</p>
      {props.transcript}
      <p className="field-hint">Volume, speed and a voice test are in Settings.</p>
    </>, next());

    case "signs": {
      const only = model.status !== "experimental";
      return frame(<>
        {title(only ? `Teach it your ${model.shortName} signs` : "Teach it a sign of your own")}
        <p>{only ? `There is no shared ${model.shortName} model yet, so SignRelay recognises only what you record.` : "A name, a place, a home sign. Record it one to three times."} {progress.withoutCamera ? "This needs the camera, so it can wait until you turn it on." : "Only the movement is kept, never video."}</p>
        {props.signs}
      </>, next("Continue"));
    }
  }
}

function Condition({ met, yes, no }: { met: boolean; yes: string; no: string }) {
  return <li data-met={met || undefined}><span className="condition-mark" aria-hidden="true">{met && <Check size={15} strokeWidth={3} />}</span><span aria-live="polite">{met ? yes : no}</span></li>;
}

type StepProps = Props & {
  title: (text: string) => ReactNode;
  next: (label?: string, disabled?: boolean, kind?: "primary" | "secondary") => ReactNode;
  frame: (content: ReactNode, actions: ReactNode) => ReactNode;
};

function Hands({ handsInView, frame, title, next }: StepProps) {
  // Once seen it stays ticked, so lowering a hand is not a failure.
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!handsInView || seen) return;
    const timer = window.setTimeout(() => setSeen(true), 500);
    return () => window.clearTimeout(timer);
  }, [handsInView, seen]);
  return frame(<>
    {title(seen ? "It found your hand" : "Raise a hand")}
    <p className="lead">{seen ? "Those are 21 points on each hand. Move, and the line below the camera moves with you." : "Hold it up in front of you, palm towards the camera."}</p>
    <ul className="guide-checks"><Condition met={seen} yes="Hand found" no="Looking for a hand" /></ul>
    <p className="field-hint">Recognition reads these points and your upper body, not the picture itself.</p>
  </>, next(seen ? "Continue" : "Continue anyway"));
}

function Practice(props: StepProps) {
  const { language, progress, status, suggestion, entries, practiceWord, onPracticeWord, frame, title, next } = props;
  const words = PRACTICE[language] ?? [];
  const sign = language === "asl" ? practiceSign(practiceWord) : null;
  const [before] = useState(() => new Set(entries.map(entry => entry.id)));
  const added = entries.filter(entry => !before.has(entry.id));
  const last = added.at(-1);
  const success = added.some(entry => sameWord(entry.text, practiceWord));
  // Recognition may simply not work for someone today. Say so before they give up.
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (last || progress.withoutCamera) return;
    const timer = window.setTimeout(() => setLong(true), 25_000);
    return () => window.clearTimeout(timer);
  }, [last, progress.withoutCamera]);

  let note: string;
  if (last && isExample(last)) note = `${last.text} is in your transcript. This one was an example, not something read from you.`;
  else if (success) note = `${practiceWord} was read from your own hands, and you added it.`;
  else if (last) note = `${last.text} was added. That was not ${practiceWord}, so you can remove it in the next step.`;
  else if (progress.withoutCamera) note = `This is an example suggestion. Choose Add to put it in the transcript, or press Enter.`;
  else if (suggestion && sameWord(suggestion, practiceWord)) note = `It suggests ${suggestion}. If that is what you signed, choose Add.`;
  else if (suggestion) note = `It suggests ${suggestion}. If that is wrong, choose Not this and try again.`;
  else if (status === "no-confident-match") note = "No confident match yet. Finish the movement, then lower your hand.";
  else if (status === "preparing") note = "Recognition is still loading. Wait a moment before you sign.";
  else if (status === "waiting-for-hands") note = "Raise your hand when you are ready.";
  else if (status === "unavailable") note = "Recognition stopped. Restart it below the camera, or continue without it.";
  else note = "Reading your movement. Lower your hand when the sign is finished.";

  return frame(<>
    {title(success || last ? "That is the whole idea" : progress.withoutCamera ? "Add your first word" : `Try signing ${practiceWord}`)}
    {!last && words.length > 1 && (
      <div className="segmented" role="radiogroup" aria-label="Sign to try">
        {words.map(word => <label key={word}><input type="radio" name="practice" value={word} checked={word === practiceWord} onChange={() => onPracticeWord(word)} /><span>{word}</span></label>)}
      </div>
    )}
    {!progress.withoutCamera && !last && (sign ? (
      <figure className="guide-demo">
        <SigningHand signs={[sign]} label={`Demonstration drawing of ${practiceWord}: ${SIGNS[sign].how}`} />
        <figcaption><strong>{SIGNS[sign].how}</strong> Then lower your hand.<span>Demonstration, a drawing in ASL</span></figcaption>
      </figure>
    ) : <p>There is no drawing for {MODEL_ADAPTERS[language].shortName} yet. Sign {practiceWord} the way you know it, then lower your hand.</p>)}
    <p className={`guide-note ${success ? "good" : ""}`} aria-live="polite">{note}</p>
    {long && !last && <p className="field-hint">Still nothing? Light, distance and personal style all matter, and this is a research preview. You can go on and try again later.</p>}
  </>, last ? next() : next(progress.withoutCamera ? "Skip this example" : "Continue without it", false, "secondary"));
}

/** Practising without a camera: the drawn sign stands where the camera would be. */
export function DemonstrationStage({ word }: { word: string }) {
  const sign = practiceSign(word) ?? "YES";
  return (
    <figure className="demo-stage">
      <SigningHand signs={[sign]} label={`Demonstration drawing of ${SIGNS[sign].text}: ${SIGNS[sign].how}`} />
      <figcaption>Demonstration, a drawing in ASL</figcaption>
    </figure>
  );
}

/** Fills the camera's place until there is a camera to show. */
export function GuideFigure({ language }: { language: LanguageId }) {
  const trace = useMemo(() => new MotionTrace(), []);
  const [view, setView] = useState<{ sign: SignName; phase: DemoPhase }>({ sign: "YES", phase: "signing" });
  return (
    <figure className="guide-figure">
      <SigningHand signs={["YES", "HELLO", "NO"]} trace={trace} label="Drawing of a hand signing Yes, Hello and No in American Sign Language" onPhase={(sign, phase) => setView({ sign, phase })} />
      <div className="relay-strip">
        <RelayLine trace={trace} live />
        <div className="relay-row">
          <div className="relay-reading">
            <figcaption className="recognition-state">Illustration{language === "asl" ? "" : " in ASL"}, not live</figcaption>
            <div className="figure-word" aria-hidden="true">{view.phase !== "signing" && <RelayWord key={view.sign} state={view.phase === "added" ? "added" : "suggested"}>{SIGNS[view.sign].text}</RelayWord>}</div>
          </div>
        </div>
      </div>
    </figure>
  );
}

