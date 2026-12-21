"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import type { OnboardingStatus } from "@/lib/browser-storage";
import { MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";
import { ProductStory } from "./cinematic/product-story";
import "./cinematic/tutorial.css";

type Props = {
  selected: LanguageId;
  onClose: (status: OnboardingStatus) => void;
  message: string;
};

export function OnboardingTour({ selected, onClose, message }: Props) {
  const [added, setAdded] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  function finish() {
    onClose(added ? "completed" : "dismissed");
  }

  return (
    <main id="main" className="practice-page" onKeyDown={event => {
      if (event.key === "Escape" && event.target instanceof HTMLElement && !event.target.closest("form")) finish();
    }}>
      <header>
        <span>SignRelay</span>
        <button type="button" className="button ghost small" onClick={finish}>
          Close example <X size={17} aria-hidden="true" />
        </button>
      </header>
      <section aria-labelledby="practice-title">
        <h1 ref={heading} tabIndex={-1} id="practice-title">Try a word.</h1>
        <p>This is a sample. Your camera stays off and nothing is saved to your transcript.</p>
        <ProductStory onConfirm={() => setAdded(true)} />
        {message && <p role="alert">{message}</p>}
        <button type="button" className="practice-open" onClick={finish}>
          Open {MODEL_ADAPTERS[selected].shortName} translator <ArrowRight size={17} aria-hidden="true" />
        </button>
      </section>
    </main>
  );
}
