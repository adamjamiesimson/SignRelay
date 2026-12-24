"use client";

import { ChevronDown } from "lucide-react";
import { OUT_OF_PROFILE_LABEL, isLanguageAvailable } from "@/lib/build-profile";
import { LANGUAGE_LIST, MODEL_ADAPTERS, type LanguageId } from "@/lib/model-adapters";

/** A native select under a quiet label: the platform's own list on phones, and
 * no custom keyboard behaviour to learn. */
export function WorkspaceLanguageSwitcher({ selected, reachable, onChange }: { selected: LanguageId; reachable: LanguageId[] | null; onChange: (language: LanguageId) => void }) {
  const away = (id: LanguageId) => reachable !== null && id !== selected && !reachable.includes(id);
  const option = (language: (typeof LANGUAGE_LIST)[number]) => (
    <option key={language.id} value={language.id} disabled={!isLanguageAvailable(language.id) || away(language.id)}>
      {language.shortName} · {language.language}{isLanguageAvailable(language.id) ? "" : ` (${OUT_OF_PROFILE_LABEL.toLowerCase()})`}{isLanguageAvailable(language.id) && away(language.id) ? " (needs a connection)" : ""}
    </option>
  );
  return (
    <span className="workspace-language-switcher">
      <span className="language-current" aria-hidden="true"><strong>{MODEL_ADAPTERS[selected].shortName}</strong><span>{MODEL_ADAPTERS[selected].language}</span><ChevronDown size={16} /></span>
      <select value={selected} onChange={event => onChange(event.target.value as LanguageId)} aria-label="Change sign language">
        <optgroup label="Automatic recognition · experimental">{LANGUAGE_LIST.filter(item => item.status === "experimental").map(option)}</optgroup>
        <optgroup label="Teach your own signs · no automatic model">{LANGUAGE_LIST.filter(item => item.status !== "experimental").map(option)}</optgroup>
      </select>
    </span>
  );
}
