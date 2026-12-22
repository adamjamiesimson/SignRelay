import type { ReactNode } from "react";

/** The one visual rule for words: a dashed line under a suggestion, a solid
 * line once someone has added it. The state is always also written in text. */
export function RelayWord({ state, children, as: Tag = "strong" }: { state: "suggested" | "added" | "tentative"; children: ReactNode; as?: "strong" | "span" }) {
  return <Tag className="relay-word" data-state={state}>{children}</Tag>;
}
