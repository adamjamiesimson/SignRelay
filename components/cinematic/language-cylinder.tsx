import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { isLanguageAvailable, OUT_OF_PROFILE_LABEL } from "@/lib/build-profile";
import { LANGUAGE_LIST, type LanguageId, type ModelAdapter } from "@/lib/model-adapters";
import { clamp, visibleFrames } from "./motion";

const experimental = LANGUAGE_LIST.filter(language => language.status === "experimental");
const personal = LANGUAGE_LIST.filter(language => language.status !== "experimental");
const wrap = (index: number, length: number) => ((index % length) + length) % length;

function position(language: LanguageId) {
  const index = experimental.findIndex(item => item.id === language);
  return index >= 0 ? { isExperimental: true, index } :
    { isExperimental: false, index: Math.max(0, personal.findIndex(item => item.id === language)) };
}

function status(language: ModelAdapter) {
  if (language.status === "experimental") return "Experimental recognition";
  if (language.status === "preparing") return "Signer-taught · Model in development";
  return "Signer-taught workspace";
}

export function LanguageCylinder({ active, selected, onSelect }: {
  active: boolean;
  selected: LanguageId;
  onSelect: (language: LanguageId) => unknown;
}) {
  const [selection, setSelection] = useState(selected);
  const [isExperimental, setExperimental] = useState(() => position(selected).isExperimental);
  const [index, setIndex] = useState(() => position(selected).index);
  const [dragging, setDragging] = useState(false);
  const languages = isExperimental ? experimental : personal;
  const current = languages[wrap(index, languages.length)];
  const rotor = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const frame = useRef<ReturnType<typeof visibleFrames> | null>(null);
  const movement = useRef({ current: index, target: index, skew: 0 });
  const drag = useRef<{ id: number; x: number; previous: number; time: number; speed: number } | null>(null);

  if (selected !== selection) {
    const next = position(selected);
    setSelection(selected);
    if (current.id !== selected) {
      setExperimental(next.isExperimental);
      setIndex(next.index);
    }
  }

  useEffect(() => {
    movement.current.target = index;
    frame.current?.wake();
  }, [index]);

  useEffect(() => {
    const element = scene.current, surface = rotor.current;
    if (!active || !element || !surface) return;
    const state = movement.current;
    const controller = visibleFrames(element, (_time, dt) => {
      const target = state.target + state.skew;
      state.current += (target - state.current) * (1 - Math.exp(-dt * (drag.current ? 20 : 11)));
      if (Math.abs(target - state.current) < 0.003) state.current = target;
      surface.style.setProperty("--turn", `${(state.target - state.current) * 43}deg`);
      return Math.abs(target - state.current) > 0.006;
    });
    frame.current = controller;
    const scroll = () => {
      const top = element.getBoundingClientRect().top;
      if (top > window.innerHeight || top + element.clientHeight < 0 || drag.current) return;
      const midpoint = (top + element.clientHeight * 0.5) / window.innerHeight;
      state.skew = clamp((midpoint - 0.5) * 0.52, -0.32, 0.32);
      controller.wake();
    };
    window.addEventListener("scroll", scroll, { passive: true });
    scroll();
    return () => {
      controller.dispose();
      frame.current = null;
      window.removeEventListener("scroll", scroll);
      surface.style.removeProperty("--turn");
      drag.current = null;
      state.current = state.target = Math.round(state.target);
      state.skew = 0;
    };
  }, [active]);

  function move(next: number) {
    movement.current.target = next;
    setIndex(next);
    frame.current?.wake();
  }
  function changeGroup(experimental: boolean) {
    if (experimental === isExperimental) return;
    movement.current.current = movement.current.target = 0;
    setIndex(0);
    setExperimental(experimental);
    frame.current?.wake();
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (!active || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag.current = { id: event.pointerId, x: event.clientX, previous: event.clientX, time: event.timeStamp, speed: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function shift(event: PointerEvent<HTMLDivElement>) {
    const input = drag.current;
    if (input?.id !== event.pointerId) return;
    const dt = Math.max(10, event.timeStamp - input.time);
    input.speed = (input.speed + (input.previous - event.clientX) / dt) * 0.5;
    input.previous = event.clientX;
    input.time = event.timeStamp;
    movement.current.skew = clamp((input.x - event.clientX) / 140, -2.1, 2.1);
    frame.current?.wake();
  }
  function end(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const input = drag.current;
    if (input?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    const momentum = event.timeStamp - input.time < 140 ? input.speed * 0.76 : 0;
    const change = Math.round(clamp(movement.current.skew + momentum, -2, 2));
    movement.current.skew = 0;
    move(index + (cancelled ? 0 : change));
  }
  const offsets = active ? [-3, -2, -1, 0, 1, 2, 3] : [0];

  return (
    <div className="cine-language-showcase">
      <div className="cine-language-switch" aria-label="Recognition modes" role="group">
        <button type="button" aria-pressed={isExperimental} onClick={() => changeGroup(true)}>Experimental models</button>
        <button type="button" aria-pressed={!isExperimental} onClick={() => changeGroup(false)}>Signer-taught</button>
      </div>
      <div className="cine-carousel" ref={scene} data-dragging={dragging} role="region" aria-label="Sign language carousel"
        aria-roledescription="carousel" tabIndex={0}
        onKeyDown={event => {
          if (event.target !== event.currentTarget) return;
          const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (offset) { event.preventDefault(); move(index + offset); }
        }}>
        <div className="cine-carousel-viewport" onPointerDown={start} onPointerMove={shift} onPointerUp={end}
          onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}>
          <div className="cine-cylinder-ring" aria-hidden="true" />
          <div className="cine-carousel-rotor" ref={rotor} aria-hidden="true">
            {offsets.map(offset => {
              const language = languages[wrap(index + offset, languages.length)];
              return (
                <div key={index + offset} className="cine-language-tile" data-front={offset === 0}
                  style={{ "--angle": `${offset * 43}deg`, "--depth": Math.abs(offset) } as CSSProperties}>
                  <span>{language.shortName}</span>
                  <strong>{language.language}</strong>
                  <small>{status(language)}</small>
                </div>
              );
            })}
          </div>
        </div>
        <div className="cine-carousel-controls">
          <button type="button" aria-label="Previous language" onClick={() => move(index - 1)}><ChevronLeft aria-hidden="true" size={20} /></button>
          <p aria-live="polite" aria-atomic="true">
            <span className="sr-only">{current.language}. {status(current)}. </span>
            {wrap(index, languages.length) + 1} <span aria-hidden="true">/</span><span className="sr-only"> of </span> {languages.length}
          </p>
          <button type="button" aria-label="Next language" onClick={() => move(index + 1)}><ChevronRight aria-hidden="true" size={20} /></button>
        </div>
      </div>
      <div className="cine-language-actions">
        <button type="button" className="cine-quiet" disabled={!isLanguageAvailable(current.id)} aria-label={`Select ${current.language}`}
          onClick={() => onSelect(current.id)} aria-pressed={selected === current.id}>
          {selected === current.id ? `${current.shortName} selected` : `Select ${current.shortName}`}
        </button>
        {!isLanguageAvailable(current.id) && <span>{OUT_OF_PROFILE_LABEL}</span>}
        <Link className="cine-quiet" href="/languages">Compare workspaces</Link>
      </div>
    </div>
  );
}
