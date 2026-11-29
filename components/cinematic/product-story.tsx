import Image from "next/image";
import Link from "next/link";
import { AudioLines, Camera, Check, ScanLine, Type } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { clamp, mix, useScrollScene } from "./motion";

const stages = [
  { title: "Camera capture", body: "With your permission, your browser reads frames from your camera.", icon: Camera },
  { title: "Landmark tracking", body: "Live workspaces track hands, face and upper body to follow the movement of a sign.", icon: ScanLine },
  { title: "Sign recognition", body: "The selected workspace looks for a supported or signer-taught sign. Uncertain matches can be withheld.", icon: Check },
  { title: "Editable text", body: "Review, edit and copy confirmed words in your transcript.", icon: Type },
  { title: "Text to speech", body: "Read the transcript aloud through your browser’s speech controls.", icon: AudioLines },
];

export function ProductStory({ active }: { active: boolean }) {
  const [stage, setStage] = useState(0);
  const root = useRef<HTMLElement>(null);
  const steps = useRef<HTMLOListElement>(null);
  const animation = useRef({ progress: 0, current: 0, scrollY: -1 });
  const draw = useCallback((element: HTMLElement, dt: number) => {
    const track = steps.current?.getBoundingClientRect();
    if (!track) return false;
    const state = animation.current;
    if (state.scrollY !== window.scrollY) {
      state.scrollY = window.scrollY;
      const progress = clamp((window.innerHeight * 0.60 - track.top) / track.height);
      state.progress = progress * (stages.length - 1);
      setStage(Math.round(state.progress));
    }
    state.current = mix(state.current, state.progress, 1 - Math.exp(-dt * 8));
    const position = state.current;
    element.style.setProperty("--device-yaw", `${Math.cos(position * Math.PI * 0.69) * -23}deg`);
    element.style.setProperty("--device-pitch", `${7 + Math.sin(position * 1.22) * 7}deg`);
    element.style.setProperty("--device-roll", `${Math.sin(position * 0.91) * 3 - 4}deg`);
    return Math.abs(state.progress - state.current) > 0.008;
  }, []);
  useScrollScene(root, active, draw);

  return (
    <section className="cine-product cine-wrap" id="how-it-works" aria-labelledby="cine-product-title" ref={root}>
      <div className="cine-section-lead">
        <p className="cine-kicker">How it works</p>
        <h2 id="cine-product-title">From movement<br />to meaning.</h2>
      </div>
      <div className="cine-product-layout">
        <figure className="cine-product-plate">
          <div className="cine-device-perspective">
            <div className="cine-device" aria-hidden="true">
              <div className="cine-device-back" />
              <div className="cine-device-rim" />
              <div className="cine-device-face">
                <div className="cine-device-toolbar"><i /><i /><i /><span>SignRelay</span></div>
                <div className="cine-device-screen" data-stage={stage}>
                  <div className="cine-device-capture">
                    <Image src="/art/signing-study.webp" width={1152} height={768} alt="" unoptimized />
                    <Image className="cine-device-overlay" src="/art/signing-landmarks.webp" width={1152} height={768} alt="" unoptimized />
                    <span className="cine-device-corners" />
                  </div>
                  <div className="cine-device-decode">
                    <ScanLine size={34} strokeWidth={1.2} />
                    <span>Checking sequence</span>
                    <i /><i /><i />
                  </div>
                  <div className="cine-device-transcript">
                    <span>Example transcript</span>
                    <strong>Hello.</strong>
                    <div className="cine-waveform">{[9, 14, 20, 30, 21, 13, 24, 36, 25, 15, 20, 30, 19, 12, 8].map((height, i) => (
                      <i key={i} style={{ height }} />
                    ))}<AudioLines size={19} /></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <figcaption><span>Pipeline illustration</span><span aria-hidden="true">{stages[stage].title}</span></figcaption>
        </figure>
        <ol className="cine-product-steps" ref={steps}>
          {stages.map(({ title, body, icon: Icon }, index) => (
            <li key={title} data-current={stage === index}>
              <button type="button" aria-current={stage === index ? "step" : undefined} onClick={() => {
                animation.current.current = animation.current.progress = index;
                animation.current.scrollY = window.scrollY;
                setStage(index);
              }}>
                <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
                <span>{title}</span>
              </button>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </div>
      <Link className="cine-quiet" href="/how-it-works">Read how SignRelay works</Link>
    </section>
  );
}
