import Link from "next/link";
import { AudioLines, Fingerprint, Hand, Languages, ScanLine, ShieldCheck } from "lucide-react";
import { useCallback, useRef } from "react";
import { clamp, useScrollScene } from "./motion";

const features = [
  { title: "Custom signs", text: "Teach your workspace signs using your own examples.", icon: Hand, href: "/how-it-works" },
  { title: "Multilingual recognition", text: "Choose a language workspace and see which recognition modes it supports.", icon: Languages, href: "/languages" },
  { title: "On-device processing", text: "Tracking and recognition run locally in your browser.", icon: Fingerprint, href: "/how-it-works" },
  { title: "Text to speech", text: "Read your transcript aloud using your browser’s speech controls.", icon: AudioLines, href: "/how-it-works" },
  { title: "Real-time tracking", text: "Follow hand movement live in the landmark-based workspaces.", icon: ScanLine, href: "/models" },
  { title: "Privacy", text: "SignRelay keeps camera frames in device memory.", icon: ShieldCheck, href: "/privacy" },
];

export function FeatureGallery({ active }: { active: boolean }) {
  const gallery = useRef<HTMLUListElement>(null);
  const physics = useRef({ scroll: null as number | null, position: 0, velocity: 0 });
  const draw = useCallback((element: HTMLElement, dt: number) => {
    const spring = physics.current, scroll = window.scrollY;
    if (spring.scroll === null) spring.scroll = scroll;
    const speed = clamp((scroll - spring.scroll) / Math.max(dt, 0.012), -2600, 2600);
    spring.scroll = scroll;
    spring.velocity += (speed * 0.024 - spring.position * 108 - spring.velocity * 13) * dt;
    spring.position += spring.velocity * dt;
    const pinch = clamp(spring.position, -0.055, 0.055);
    element.style.setProperty("--pinch", String(pinch));
    element.style.setProperty("--pinch-strength", String(Math.abs(pinch)));
    return Math.abs(spring.position) + Math.abs(spring.velocity) > 0.0007;
  }, []);
  useScrollScene(gallery, active, draw);

  return (
    <section className="cine-features cine-wrap" aria-labelledby="cine-features-title">
      <div className="cine-section-lead">
        <p className="cine-kicker">The workspace</p>
        <h2 id="cine-features-title">Built for the way<br />you communicate.</h2>
      </div>
      <ul ref={gallery} className="cine-feature-list">
        {features.map(({ title, text, icon: Icon, href }) => (
          <li key={title}>
            <div className="cine-feature-skin" aria-hidden="true" />
            <Link href={href}>
              <Icon size={25} strokeWidth={1.5} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
