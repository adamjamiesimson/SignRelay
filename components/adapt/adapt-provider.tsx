"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { LanguageId } from "@/lib/model-adapters";
import { AdaptSession, type Observation } from "@/lib/adapt/session";
import { AdaptStore } from "@/lib/adapt/store";

export type AdaptContext = { store: AdaptStore; session: AdaptSession | null; language: LanguageId };
const Context = createContext<AdaptContext | null>(null);

/**
 * Opens local storage and runs one recognition session for `language`. Everything in
 * components/adapt must be inside it. Feed camera frames to `useAdapt().session.pushFrame`.
 */
export function AdaptProvider({ language, children, fallback = null }: { language: LanguageId; children: ReactNode; fallback?: ReactNode }) {
  const [store, setStore] = useState<AdaptStore | null>(null);
  const [error, setError] = useState("");
  const [session, setSession] = useState<AdaptSession | null>(null);

  useEffect(() => {
    let current = true;
    AdaptStore.open().then(opened => { if (current) setStore(opened); }, reason => { if (current) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    if (!store) return;
    const next = new AdaptSession(store, language);
    const timer = window.setTimeout(() => setSession(next), 0);
    return () => { window.clearTimeout(timer); next.close(); setSession(null); };
  }, [store, language]);

  if (error) return <p role="alert" className="notice error">{error}</p>;
  if (!store) return fallback;
  return <Context.Provider value={{ store, session, language }}>{children}</Context.Provider>;
}

/** For an app that already opened the store and owns the session (components/workspace/personal.tsx). */
export function AdaptScope({ children, ...value }: AdaptContext & { children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Re-renders when stored signs or settings change. */
export function useAdapt() {
  const context = useContext(Context);
  if (!context) throw new Error("Use Adapt components inside <AdaptProvider>.");
  useSyncExternalStore(context.store.subscribe, context.store.getRevision, () => 0);
  return context;
}

/** The latest recognised sign, or null after a reset. */
export function useObservation() {
  const { session } = useAdapt();
  const [observation, setObservation] = useState<Observation | null>(null);
  useEffect(() => session?.onResult(setObservation), [session]);
  // `forget` clears the session's copy, so never offer to correct something already discarded.
  return { observation: observation && session?.observation === observation ? observation : null,
    dismiss: () => { session?.forget(); setObservation(null); } };
}

export function useEngineStatus() {
  const { session } = useAdapt();
  const [status, setStatus] = useState(session?.status);
  useEffect(() => {
    if (!session) return;
    const update = () => setStatus(session.status);
    const timer = window.setTimeout(update, 0);
    const stop = session.onStatus(update);
    return () => { window.clearTimeout(timer); stop(); };
  }, [session]);
  return status ?? { state: "off" as const, network: false };
}

export const message = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
