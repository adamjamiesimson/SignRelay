"use client";

import Image from "next/image";
import { CircleHelp, EyeOff, LogOut, Settings2, X } from "lucide-react";
import type { LanguageId } from "@/lib/model-adapters";
import { WorkspaceLanguageSwitcher } from "./language-select";

type Props = {
  selected: LanguageId;
  guiding: "first" | "replay" | null;
  onHome: () => void;
  onLanguage: (language: LanguageId) => void;
  onHelp: () => void;
  onSettings: () => void;
  onEnd: () => void;
  privately: boolean;
  /** Without a connection: the languages this device can still open. */
  reachable: LanguageId[] | null;
  onLeaveGuide: () => void;
};

/** The translator's only chrome. During the introduction it shows the mark and a way out. */
export function WorkspaceBar({ selected, guiding, onHome, onLanguage, onHelp, onSettings, onEnd, privately, reachable, onLeaveGuide }: Props) {
  return (
    <header className="workspace-bar" data-guiding={guiding ?? undefined}>
      <button type="button" className="brand" onClick={onHome} aria-label="SignRelay, back to the start page">
        <Image className="brand-mark" src="/signrelay-mark.webp" width={32} height={32} alt="" unoptimized />
        <span className="brand-wordmark" aria-hidden="true">SignRelay</span>
      </button>
      {guiding ? (
        <button type="button" className="button quiet small" onClick={onLeaveGuide}>
          {guiding === "replay" ? "Close introduction" : "Do this later"}<X aria-hidden="true" size={18} />
        </button>
      ) : (
        <div className="workspace-bar-actions">
          {privately && <span className="private-mark" title="Private session: nothing is saved"><EyeOff aria-hidden="true" size={18} /><span aria-hidden="true">Private</span><i className="sr-only">Private session</i></span>}
          <WorkspaceLanguageSwitcher selected={selected} reachable={reachable} onChange={onLanguage} />
          {selected !== "rsl" && selected !== "bdsl" && (
            <button type="button" className="icon-button" onClick={onHelp} aria-label="Replay the introduction" title="Introduction"><CircleHelp aria-hidden="true" size={22} /></button>
          )}
          <button type="button" className="icon-button" onClick={onSettings} aria-label="Settings" title="Settings"><Settings2 aria-hidden="true" size={22} /></button>
          <button type="button" className="icon-button" onClick={onEnd} aria-label="End session" title="End session"><LogOut aria-hidden="true" size={21} /></button>
        </div>
      )}
    </header>
  );
}
