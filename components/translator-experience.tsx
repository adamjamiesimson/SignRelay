"use client";

import dynamic from "next/dynamic";
import { flushSync } from "react-dom";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_SETTINGS,
  clearLocalSignRelayData,
  loadDraft,
  loadHistory,
  loadLanguage,
  loadSettings,
  saveDraft,
  saveLanguage,
  saveSession,
  saveSettings,
  type SpeechSettings,
  type TranscriptEntry,
  type TranscriptSession,
} from "@/lib/browser-storage";
import {
  clearCalibrationTemplates,
  deleteCalibrationGloss,
  loadCalibrationTemplates,
  saveCalibrationTemplate,
} from "@/lib/calibration-storage";
import {
  createCustomVocabularyEntry,
  isLanguageId,
  MODEL_ADAPTERS,
  PERSONAL_STARTER_VOCABULARY,
  type AslVocabularyEntry,
  type LanguageId,
} from "@/lib/model-adapters";
import { isRecentDuplicate } from "@/lib/decoder";
import { calibrationFrames, prepareCalibrationSequence } from "@/lib/personalized-recognition";
import { AslV3Tracker } from "@/lib/asl-v3-tracker";
import { VisionEngine } from "@/lib/vision-engine";
import { NO_WEBGL } from "@/lib/webgl";
import { RecognitionSession } from "@/lib/recognition-session";
import { recognitionStatus, usefulFeedback } from "@/lib/recognition-status";
import { ASL_ONLY, ASL_V3_ENABLED, isLanguageAvailable } from "@/lib/build-profile";
import { REHEARSAL, RehearsalScript } from "@/lib/rehearsal";
import { formatPerfReadout, RollingTimer, ThroughputMonitor } from "@/lib/frame-perf";
import { formatAslV31Diagnostics, type AslV31Diagnostics, type AslV31UiCounts } from "@/lib/asl-v31-diagnostics";
import { shouldAnalyseFrame } from "@/lib/frame-timing";
import { capabilityStatus, SIGN_LANGUAGE_NOTE, workspaceModel } from "@/lib/capability-status";
const RslRecognizer = dynamic(() => import("@/components/rsl-recognizer").then(module => module.RslRecognizer));
const BdslRecognizer = dynamic(() => import("@/components/bdsl-recognizer").then(module => module.BdslRecognizer));
import type {
  CalibrationTemplate,
  DetectionStatus,
  VisionFrame,
  WorkerConfirmation,
  WorkerMessage,
  WorkerSuggestion,
} from "@/lib/vision-types";
import { applyTheme } from "@/lib/theme";
import { MotionTrace } from "@/lib/motion-trace";
import { missingVoice, SpeechQueue, type SpokenWord } from "@/lib/speech-queue";
import { GUIDE_START, PRACTICE, loadGuide, moveGuide, resumeStep, saveGuide, type GuideProgress, type Purpose } from "@/lib/onboarding";
import { changeView, flyWord, markFlight, type FlightStart } from "@/lib/word-flight";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { Landing } from "./landing";
import { LanguagePicker } from "./language-picker";
import { WorkspaceBar } from "./workspace/bar";
import { DemonstrationStage, Guide, GuideFigure } from "./workspace/guide";
import { HistoryPanel } from "./workspace/history";
import { RelayStrip, ResearchNote } from "./workspace/relay-strip";
import { SettingsSheet } from "./workspace/settings";
import { SignsPanel, type CalibrationState } from "./workspace/signs";
import { Stage } from "./workspace/stage";
import { Transcript, isExample } from "./workspace/transcript";
import { useLowLight } from "./workspace/use-low-light";
import { useOnline } from "./workspace/use-online";

type Step = "welcome" | "workspace";
type CameraState = "idle" | "requesting" | "loading" | "active" | "denied" | "error";
type RecognitionState = "listening" | "processing" | "uncertain";
type Panel = "transcript" | "signs" | "history";
type GuideState = GuideProgress & { replay: boolean; resumed: boolean };

const HIDDEN_CAMERA_MS = 60_000;
const HIDDEN_CAMERA_MESSAGE = "The camera was turned off because this page was out of view.";

const EMPTY_DETECTION: DetectionStatus = {
  person: false,
  hands: false,
  face: false,
  pose: false,
};

export function TranslatorExperience() {
  const [step, setStep] = useState<Step>("welcome");
  const [selected, setSelected] = useState<LanguageId>("asl");
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraMessage, setCameraMessage] = useState("Camera is off");
  const [detection, setDetection] = useState<DetectionStatus>(EMPTY_DETECTION);
  const [recognitionState, setRecognitionState] = useState<RecognitionState>("listening");
  const [candidate, setCandidate] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<WorkerSuggestion | null>(null);
  const [bufferSize, setBufferSize] = useState(0);
  const [recognitionFeedback, setRecognitionFeedback] = useState("");
  const [recognitionUnavailable, setRecognitionUnavailable] = useState(false);
  const [motionReason, setMotionReason] = useState<string | null>(null);
  const [visionSource, setVisionSource] = useState<VisionEngine["assetSource"] | null>(null);
  // Screen readers hear words waiting for a decision, confirmed words and camera
  // changes, never the tentative guesses in between.
  const [announcement, setAnnouncement] = useState("");
  const [transcriptMessage, setTranscriptMessage] = useState("");
  const [privacyMessage, setPrivacyMessage] = useState("");
  // Opt-in device-test readout (`?perf`): timings only, nothing is stored or sent.
  const [perfMode] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("perf"));
  const [perfReadout, setPerfReadout] = useState("");
  const [perfStages, setPerfStages] = useState<string[]>([]);
  const [perfWarning, setPerfWarning] = useState<string | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [storageMessage, setStorageMessage] = useState("");
  const [history, setHistory] = useState<TranscriptSession[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [settings, setSettings] = useState<SpeechSettings>(DEFAULT_SETTINGS);
  const [calibrationTemplates, setCalibrationTemplates] = useState<CalibrationTemplate[]>([]);
  const [calibrationWord, setCalibrationWord] = useState<AslVocabularyEntry>(() => createCustomVocabularyEntry("Personal sign")!);
  const [customWordInput, setCustomWordInput] = useState("");
  const [vocabularySearch, setVocabularySearch] = useState("");
  const [calibrationState, setCalibrationState] = useState<CalibrationState>("idle");
  const [calibrationMessage, setCalibrationMessage] = useState("Type a word or short phrase, then record the complete sign one to three times.");
  const [countdown, setCountdown] = useState(3);
  const [panel, setPanel] = useState<Panel>("transcript");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guide, setGuide] = useState<GuideState | null>(null);
  const [practiceWord, setPracticeWord] = useState("Yes");
  const [exampleWord, setExampleWord] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [recentWord, setRecentWord] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [speech] = useState(() => new SpeechQueue(setSpeaking,
    () => setTranscriptMessage("Speech is unavailable in this browser. The transcript is still available.")));
  const online = useOnline();

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraHeadingRef = useRef<HTMLHeadingElement>(null);
  const urlEntryRef = useRef<() => void>(() => {});
  const transcriptHeadingRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineRef = useRef<VisionEngine | AslV3Tracker | null>(null);
  const workerRef = useRef<RecognitionSession | null>(null);
  const suggestionRef = useRef<WorkerSuggestion | null>(null);
  const animationRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const frameErrorsRef = useRef(0);
  const cameraProgressRef = useRef(0);
  const cameraGenerationRef = useRef(0);
  const cameraPendingRef = useRef(false);
  const cameraStartupRef = useRef<AbortController | null>(null);
  const captureGenerationRef = useRef(0);
  const frameLoopRef = useRef<() => void>(() => {});
  const settingsRef = useRef(settings);
  const sessionStartedRef = useRef(0);
  const templatesRef = useRef<CalibrationTemplate[]>([]);
  const captureFramesRef = useRef<VisionFrame[]>([]);
  const captureStateRef = useRef<CalibrationState>("idle");
  const entriesRef = useRef<TranscriptEntry[]>([]);
  // Presentation only: recent movement for the line, undo snapshots, and where
  // an accepted word starts its move into the transcript.
  const [trace] = useState(() => new MotionTrace());
  const undoRef = useRef<TranscriptEntry[][]>([]);
  const editStartRef = useRef<TranscriptEntry[] | null>(null);
  const flightRef = useRef<FlightStart | null>(null);
  const addRef = useRef<() => void>(() => {});
  const dismissRef = useRef<() => void>(() => {});
  const rehearsalRef = useRef<RehearsalScript | null>(null);
  useEffect(() => {
    if (!REHEARSAL) return;
    const script = new RehearsalScript();
    rehearsalRef.current = script;
    (window as unknown as { __signrelayRehearsal?: unknown }).__signrelayRehearsal = {
      play: (frames: VisionFrame[]) => script.play(frames), get playing() { return script.playing; },
    };
    return () => { delete (window as unknown as { __signrelayRehearsal?: unknown }).__signrelayRehearsal; };
  }, []);
  // ?perf only: V3.1 stage counters from the worker and what the page did with suggestions.
  const diagnosticsRef = useRef<AslV31Diagnostics | null>(null);
  const stageCountsRef = useRef<AslV31UiCounts>({ received: 0, ignored: 0, shown: 0, added: 0, spoken: 0 });
  const perfRef = useRef({ tracking: new RollingTimer(), roundTrip: new RollingTimer(), queueWait: new RollingTimer(),
    throughput: new ThroughputMonitor(), analysed: 0, since: 0, frames: 0, handFrames: 0 });

  const model = workspaceModel(selected);
  const useAslV3 = ASL_V3_ENABLED && selected === "asl";

  const calibrationCounts = useMemo(() => {
    const counts = new Map<string, number>();
    calibrationTemplates
      .filter((template) => (template.language ?? "asl") === selected)
      .forEach((template) => counts.set(template.gloss, (counts.get(template.gloss) ?? 0) + 1));
    return counts;
  }, [calibrationTemplates, selected]);

  const trainedGlosses = useMemo(() => new Set(calibrationCounts.keys()), [calibrationCounts]);

  const calibrationVocabulary = useMemo(() => {
    const knownGlosses = new Set<string>();
    const customWords: AslVocabularyEntry[] = [];

    calibrationTemplates.filter((template) => (template.language ?? "asl") === selected).forEach((template) => {
      if (knownGlosses.has(template.gloss)) return;
      const word = createCustomVocabularyEntry(template.text || template.gloss);
      if (!word || knownGlosses.has(word.gloss)) return;
      knownGlosses.add(word.gloss);
      customWords.push(word);
    });

    return customWords;
  }, [calibrationTemplates, selected]);


  const filteredCalibrationVocabulary = useMemo(() => {
    const builtInStarter = selected === "asl" ? [] : PERSONAL_STARTER_VOCABULARY;
    const knownGlosses = new Set<string>();
    return [...calibrationVocabulary, ...builtInStarter].filter((word) => {
      if (knownGlosses.has(word.gloss)) return false;
      knownGlosses.add(word.gloss);
      return true;
    });
  }, [calibrationVocabulary, selected]);

  const visibleCalibrationVocabulary = useMemo(() => {
    const search = vocabularySearch.trim().toLocaleLowerCase();
    const matches = search
      ? filteredCalibrationVocabulary.filter((word) => `${word.text} ${word.gloss}`.toLocaleLowerCase().includes(search))
      : filteredCalibrationVocabulary;
    return matches.slice(0, search ? 200 : 80);
  }, [filteredCalibrationVocabulary, vocabularySearch]);

  const showVocabularySearch = selected !== "asl" || filteredCalibrationVocabulary.length > 80 || vocabularySearch !== "";

  const draftReadRef = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const storedSettings = loadSettings();
      settingsRef.current = storedSettings;
      // Rendered at once: the address may ask for another language next, which
      // saves these words to the history under the language they belong to.
      flushSync(() => {
        setSettings(storedSettings);
        setHistory(loadHistory());
        const draft = loadDraft();
        draftReadRef.current = true;
        if (!draft || !isLanguageAvailable(draft.language) || entriesRef.current.length) return;
        sessionStartedRef.current = draft.createdAt;
        setSelected(draft.language);
        setPracticeWord(PRACTICE[draft.language]?.[0] ?? "Hello");
        entriesRef.current = draft.entries;
        setEntries(draft.entries);
        setTranscriptMessage("Your words from last time are still here.");
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    void loadCalibrationTemplates()
      .then(setCalibrationTemplates)
      .catch(() => setCalibrationMessage("Personal vocabulary storage is unavailable in this browser."));
  }, []);

  useEffect(() => {
    templatesRef.current = calibrationTemplates;
    workerRef.current?.postMessage({ type: "templates", language: selected, templates: calibrationTemplates,
      aslEngine: useAslV3 ? "v3.1" : undefined, diagnostics: perfMode });
  }, [calibrationTemplates, selected, useAslV3, perfMode]);

  // Nobody can react to a new word this fast: a press that lands sooner was meant for the word before it.
  const replacedAtRef = useRef(-Infinity);
  const justReplaced = () => performance.now() - replacedAtRef.current < 400;
  const updateSuggestion = useCallback((next: WorkerSuggestion | null) => {
    if (next) stageCountsRef.current.shown++;
    if (next && suggestionRef.current) replacedAtRef.current = performance.now();
    suggestionRef.current = next;
    setSuggestion(next);
  }, []);

  const resetRecognition = useCallback(() => {
    const tracker = engineRef.current;
    if (tracker && "schedule" in tracker) tracker.reset();
    workerRef.current?.postMessage({ type: "reset" });
    updateSuggestion(null);
  }, [updateSuggestion]);

  const updateEntries = useCallback((next: TranscriptEntry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  useEffect(() => {
    if (!draftReadRef.current) return;
    saveDraft({ id: String(sessionStartedRef.current), language: selected, createdAt: sessionStartedRef.current,
      entries: entries.filter(entry => !isExample(entry)) });
  }, [entries, selected]);

  const resetUndo = useCallback(() => { undoRef.current = []; setCanUndo(false); }, []);
  const rememberForUndo = useCallback((snapshot: TranscriptEntry[]) => {
    undoRef.current = [...undoRef.current.slice(-29), snapshot];
    setCanUndo(true);
  }, []);

  const changeSettings = (changes: Partial<SpeechSettings>) => {
    const next = { ...settingsRef.current, ...changes };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
    if (changes.autoSpeak === false) speech.stop();
  };

  function selectLanguage(language: LanguageId) {
    if (language === selected) return true;
    // The ASL demo build does not ship other models; never open a workspace
    // that would pretend they are usable.
    if (!isLanguageAvailable(language)) {
      setStorageMessage(`${MODEL_ADAPTERS[language].language} is not included in this ASL demo build.`);
      return false;
    }
    // All entry points share this boundary, including returning home before
    // selecting another language. Keep the original transcript on save failure.
    // Words from the introduction's examples are never saved.
    const currentEntries = entriesRef.current.filter(entry => !isExample(entry));
    if (currentEntries.length) {
      const saved = saveSession({ id: String(sessionStartedRef.current), language: selected,
        createdAt: sessionStartedRef.current, entries: currentEntries });
      if (!saved) {
        setStorageMessage("Couldn't save this transcript. It has been kept here. Free browser storage before changing languages.");
        return false;
      }
      setHistory(loadHistory());
    }
    updateEntries([]);
    resetUndo();
    setSelectedEntry(null);
    setEditingId(null);
    setStorageMessage("");
    setTranscriptMessage("");
    setAnnouncement("");
    saveLanguage(language);
    setPracticeWord(PRACTICE[language]?.[0] ?? "Hello");
    // Nothing from the previous language's transcript may keep speaking.
    speech.stop();
    sessionStartedRef.current = Date.now();
    resetRecognition();
    captureGenerationRef.current++;
    setSelected(language);
    const personalSign = createCustomVocabularyEntry("Personal sign")!;
    setCalibrationWord(personalSign);
    setCustomWordInput("");
    setVocabularySearch("");
    captureStateRef.current = "idle";
    setCalibrationState("idle");
    setCalibrationMessage(`Type a ${language.toUpperCase()} word or short phrase, then record two or three examples.`);
    return true;
  }

  const speak = useCallback((words: SpokenWord[], replaceQueue = true) => {
    if (!words.some(word => word.text.trim())) return;
    const { volume, rate } = settingsRef.current;
    const voice = { volume, rate, lang: model.speechLocale };
    if (replaceQueue) setTranscriptMessage("");
    if (missingVoice(model.speechLocale)) setTranscriptMessage(`This device has no voice for ${model.shortName} words, so they may be said wrongly.`);
    if (replaceQueue) speech.replace(words, voice); else speech.add(words, voice);
  }, [model.speechLocale, model.shortName, speech]);

  const appendWord = useCallback((message: WorkerConfirmation | WorkerSuggestion) => {
    const entry: TranscriptEntry = {
      id: `${message.timestamp}-${message.gloss}`,
      text: message.text,
      gloss: message.gloss,
      confidence: message.confidence,
      timestamp: message.timestamp,
      source: message.source,
    };
    const previous = entriesRef.current.at(-1);
    if (previous?.id === entry.id || (message.type === "confirmed" && isRecentDuplicate(previous, entry))) return;
    rememberForUndo(entriesRef.current);
    updateEntries([...entriesRef.current, entry]);
    setTranscriptMessage("");
    setAnnouncement(`Confirmed: ${message.text}`);
    if (settingsRef.current.autoSpeak) speak([entry], false);
  }, [rememberForUndo, speak, updateEntries]);

  const handleWorkerMessage = useCallback((message: WorkerMessage) => {
    if (message.type === "analysis") {
      if (perfMode) {
        perfRef.current.analysed++;
        const roundTrip = workerRef.current?.lastRoundTripMs;
        if (roundTrip !== null && roundTrip !== undefined) perfRef.current.roundTrip.record(roundTrip);
        const queueWait = workerRef.current?.stats.lastQueueAgeMs;
        if (queueWait !== null && queueWait !== undefined) perfRef.current.queueWait.record(queueWait);
      }
      setRecognitionUnavailable(false);
      setRecognitionState(message.state);
      setCandidate(message.candidate);
      setBufferSize(message.bufferSize);
      setRecognitionFeedback(message.feedback ?? "");
      setMotionReason(message.motionReason ?? null);
      if (message.diagnostics) diagnosticsRef.current = message.diagnostics;
      return;
    }
    // Confirmations from a stopped or replaced session never reach here:
    // RecognitionSession drops messages from before every reset.
    if (message.type === "suggestion") {
      stageCountsRef.current.received++;
      if (useAslV3 && engineRef.current && !document.hidden) updateSuggestion(message);
      else stageCountsRef.current.ignored++;
    }
    if (message.type === "confirmed" && (!useAslV3 || message.source === "personal")) {
      updateSuggestion(null);
      appendWord(message);
    }
  }, [appendWord, perfMode, updateSuggestion, useAslV3]);

  const addSuggestedWord = () => {
    if (!suggestion || suggestion !== suggestionRef.current || document.hidden || justReplaced()) return;
    flightRef.current = markFlight(document.querySelector<HTMLElement>(".candidate-bar .relay-word"));
    updateSuggestion(null);
    if (panel !== "transcript") setPanel("transcript");
    stageCountsRef.current.added++;
    if (settingsRef.current.autoSpeak) stageCountsRef.current.spoken++;
    appendWord(suggestion);
    setRecentWord(suggestion.text);
    transcriptHeadingRef.current?.focus({ preventScroll: true });
  };
  const dismissSuggestion = () => {
    if (!suggestionRef.current || justReplaced()) return;
    updateSuggestion(null);
    cameraHeadingRef.current?.focus({ preventScroll: true });
  };
  // The introduction without a camera: a labelled example, through the same decision.
  const addExampleWord = () => {
    if (!exampleWord) return;
    flightRef.current = markFlight(document.querySelector<HTMLElement>(".candidate-bar .relay-word"));
    rememberForUndo(entriesRef.current);
    const entry = exampleEntry(exampleWord);
    updateEntries([...entriesRef.current, entry]);
    setAnnouncement(`Added example: ${exampleWord}`);
    setExampleWord(null);
    if (settingsRef.current.autoSpeak) speak([entry], false);
  };

  // Hands are busy signing: Enter accepts and Escape rejects from anywhere that
  // is not itself a control.
  // Later lessons are about words already added, so suggestions wait.
  const suggestionsShown = !guide || guide.step === "practice";
  // Before paint: a key pressed the moment a word appears must act on that word.
  useLayoutEffect(() => {
    if (!suggestionsShown) { addRef.current = dismissRef.current = () => {}; return; }
    addRef.current = exampleWord ? addExampleWord : addSuggestedWord;
    dismissRef.current = exampleWord ? () => setExampleWord(null) : dismissSuggestion;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || (event.key !== "Enter" && event.key !== "Escape")) return;
      const target = event.target instanceof Element ? event.target : null;
      if (document.querySelector("dialog[open]") || target?.closest("button, a, input, select, textarea, summary, [role=toolbar]")) return;
      if (event.key === "Enter") addRef.current(); else dismissRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!recentWord) return;
    const timer = window.setTimeout(() => setRecentWord(null), 2500);
    return () => window.clearTimeout(timer);
  }, [recentWord]);
  useLayoutEffect(() => {
    const from = flightRef.current;
    flightRef.current = null;
    const words = document.querySelectorAll<HTMLElement>(".transcript-entry .relay-word");
    if (from && words.length) flyWord(from, words[words.length - 1]);
  }, [entries.length]);

  useEffect(() => {
    if (step !== "workspace" || selected === "rsl" || (selected === "bdsl" && MODEL_ADAPTERS.bdsl.status === "experimental")) return;
    const worker = new RecognitionSession(
      () => new Worker("/workers/recognition.worker.js?v=asl-v3-1", { type: "module" }),
      handleWorkerMessage,
      status => {
        setRecognitionUnavailable(status.state === "failed");
        if (status.message) setRecognitionFeedback(status.message);
        if (status.state !== "running") {
          updateSuggestion(null);
          setCandidate(null);
          setBufferSize(0);
          setRecognitionState("listening");
        }
      },
    );
    worker.postMessage({ type: "templates", language: selected, templates: templatesRef.current,
      aslEngine: useAslV3 ? "v3.1" : undefined, diagnostics: perfMode });
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [step, selected, handleWorkerMessage, updateSuggestion, useAslV3, perfMode]);

  const stopCamera = useCallback(() => {
    cameraGenerationRef.current++;
    captureGenerationRef.current++;
    cameraPendingRef.current = false;
    cameraStartupRef.current?.abort();
    cameraStartupRef.current = null;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    engineRef.current?.close();
    engineRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    resetRecognition();
    setCameraState("idle");
    setCameraMessage("Camera is off");
    setDetection(EMPTY_DETECTION);
    setCandidate(null);
    setBufferSize(0);
    setRecognitionFeedback("");
    setMotionReason(null);
    speech.stop();
    lastVideoTimeRef.current = -1;
    frameErrorsRef.current = 0;
    captureStateRef.current = "idle";
    captureFramesRef.current = [];
    setCalibrationState("idle");
    trace.clear();
  }, [resetRecognition, speech, trace]);

  useEffect(() => {
    if (!perfMode || cameraState !== "active") return;
    const perf = perfRef.current;
    perf.tracking.reset(); perf.roundTrip.reset(); perf.queueWait.reset(); perf.throughput.reset();
    perf.analysed = 0; perf.frames = 0; perf.handFrames = 0; perf.since = performance.now();
    diagnosticsRef.current = null;
    stageCountsRef.current = { received: 0, ignored: 0, shown: 0, added: 0, spoken: 0 };
    workerRef.current?.resetStats();
    const timer = window.setInterval(() => {
      const session = workerRef.current;
      perf.throughput.tick(perf.analysed, performance.now());
      setPerfWarning(perf.throughput.warning());
      setPerfReadout(formatPerfReadout({ tracking: perf.tracking.summary(), roundTrip: perf.roundTrip.summary(), queueWait: perf.queueWait.summary(),
        seconds: (performance.now() - perf.since) / 1000, analysed: perf.analysed, session: session?.stats ?? null,
        assets: engineRef.current?.assetSource ?? null,
        recognition: session ? { state: session.state, recoveries: session.stats.recoveries } : null,
        hands: { seen: perf.handFrames, frames: perf.frames } }));
      const engine = engineRef.current;
      setPerfStages(diagnosticsRef.current && engine && "trackingMode" in engine
        ? formatAslV31Diagnostics(diagnosticsRef.current, stageCountsRef.current, perf.frames, engine.trackingMode) : []);
    }, 1000);
    return () => { window.clearInterval(timer); setPerfWarning(null); setPerfStages([]); };
  }, [perfMode, cameraState]);

  useEffect(() => () => {
    cameraGenerationRef.current++;
    captureGenerationRef.current++;
    cameraStartupRef.current?.abort();
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    engineRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    speech.stop();
  }, [speech]);

  const drawOverlay = useCallback((frame: VisionFrame) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!settingsRef.current.showOverlay) return;

    // Sized to the video, so the marks look the same on every camera.
    const unit = Math.min(canvas.width, canvas.height) / 480;
    const drawPoints = (points: Array<{ x: number; y: number }>, color: string, radius: number) => {
      context.fillStyle = color;
      for (const point of points) {
        context.beginPath();
        context.arc(point.x * canvas.width, point.y * canvas.height, radius * unit, 0, Math.PI * 2);
        context.fill();
      }
    };

    context.lineCap = "round";
    context.lineWidth = 2 * unit;
    context.strokeStyle = "rgba(53, 205, 245, .85)";
    const connections = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
    frame.hands.forEach((hand) => {
      for (const [a, b] of connections) {
        const start = hand.landmarks[a];
        const end = hand.landmarks[b];
        if (!start || !end) continue;
        context.beginPath();
        context.moveTo(start.x * canvas.width, start.y * canvas.height);
        context.lineTo(end.x * canvas.width, end.y * canvas.height);
        context.stroke();
      }
      drawPoints(hand.landmarks, "#ffffff", 3);
    });
    drawPoints(frame.face, "rgba(255, 255, 255, .55)", 1.8);
    drawPoints(frame.pose, "rgba(255, 255, 255, .55)", 2.4);
  }, []);

  const handleTrackedFrame = useCallback((frame: VisionFrame, trackingMs: number) => {
    if (perfMode) {
      perfRef.current.tracking.record(trackingMs);
      perfRef.current.frames++;
      if (frame.hands.length) perfRef.current.handFrames++;
    }
    const nextDetection = {
      person: frame.face.length > 0 || frame.pose.length > 0,
      hands: frame.hands.length > 0,
      face: frame.face.length > 0,
      pose: frame.pose.length > 0,
    };
    setDetection(current => current.person === nextDetection.person && current.hands === nextDetection.hands
      && current.face === nextDetection.face && current.pose === nextDetection.pose ? current : nextDetection);
    drawOverlay(frame);
    trace.pushFrame(frame, performance.now());
    if (captureStateRef.current === "recording") captureFramesRef.current.push(frame);
    else if (captureStateRef.current !== "countdown" && captureStateRef.current !== "saving") {
      workerRef.current?.postMessage({ type: "frame", frame });
    }
    frameErrorsRef.current = 0;
  }, [drawOverlay, perfMode, trace]);

  const handleTrackingError = useCallback((error: unknown, fatal = false) => {
    if (process.env.NODE_ENV === "development") console.warn("A video frame could not be processed", error);
    if (frameErrorsRef.current === 0) {
      resetRecognition();
      setDetection(EMPTY_DETECTION);
      setCandidate(null);
      setBufferSize(0);
      setRecognitionState("listening");
      setRecognitionFeedback("");
      setMotionReason(null);
    }
    if (++frameErrorsRef.current < 5 && !fatal) return;
    stopCamera();
    setCameraState("error");
    setCameraMessage("Hand tracking stopped. Start the camera again to reload tracking.");
  }, [resetRecognition, stopCamera]);

  const runFrameLoop = useCallback(() => {
    const video = videoRef.current;
    const engine = engineRef.current;
    const now = performance.now();
    // A track can end without an "ended" event (stopped by script, some drivers,
    // revoked permission), and some browsers keep advancing the video clock.
    const tracks = streamRef.current?.getVideoTracks() ?? [];
    if (engine && tracks.length && tracks.every((track) => track.readyState === "ended")) {
      stopCamera();
      setCameraState("error");
      setCameraMessage("The camera was disconnected or stopped by your device. Start the camera again to reconnect.");
      return;
    }
    if (video && engine && !document.hidden) {
      if (video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) cameraProgressRef.current = now;
      if (now - cameraProgressRef.current >= 8000) {
        stopCamera();
        setCameraState("error");
        setCameraMessage("The camera stopped sending video. Start the camera again to reconnect.");
        return;
      }
    }
    if (!video || !engine || video.readyState < 2 || document.hidden) {
      animationRef.current = requestAnimationFrame(frameLoopRef.current);
      return;
    }

    if ("schedule" in engine) {
      if (video.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = video.currentTime;
        engine.schedule(video, now);
      }
    } else if (shouldAnalyseFrame(now, lastFrameRef.current, video.currentTime, lastVideoTimeRef.current)) {
      lastFrameRef.current = now;
      lastVideoTimeRef.current = video.currentTime;
      try {
        const trackingStarted = performance.now();
        // Rehearsal builds only: while a script plays, synthetic landmarks replace
        // the tracker, which is not run (its output would be discarded).
        const frame = (REHEARSAL ? rehearsalRef.current?.next(now) : null) ?? engine.process(video, now);
        handleTrackedFrame(frame, performance.now() - trackingStarted);
      } catch (error) {
        handleTrackingError(error);
        if (!engineRef.current) return;
      }
    }
    animationRef.current = requestAnimationFrame(frameLoopRef.current);
  }, [handleTrackedFrame, handleTrackingError, stopCamera]);

  useEffect(() => {
    frameLoopRef.current = runFrameLoop;
  }, [runFrameLoop]);

  const requestCameraForLanguage = useCallback(async (language: LanguageId) => {
    if (cameraPendingRef.current || engineRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraMessage("This browser does not expose camera access.");
      return;
    }
    const generation = ++cameraGenerationRef.current;
    const trackerStartup = new AbortController();
    const useV3Tracker = ASL_V3_ENABLED && language === "asl";
    cameraStartupRef.current = trackerStartup;
    cameraPendingRef.current = true;
    setCameraState("requesting");
    setCameraMessage("Waiting for camera permission");
    let loadingVision = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: useV3Tracker
          ? { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
          : { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (generation !== cameraGenerationRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      for (const track of stream.getVideoTracks()) track.addEventListener("ended", () => {
        if (generation !== cameraGenerationRef.current) return;
        stopCamera();
        setCameraState("error");
        setCameraMessage("The camera was disconnected or stopped by your device. Start the camera again to reconnect.");
      }, { once: true });
      if (!videoRef.current) throw new Error("Camera view was not ready");
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      if (generation !== cameraGenerationRef.current) return;

      setCameraState("loading");
      setCameraMessage("Preparing hand and pose tracking…");
      loadingVision = true;
      const engine = useV3Tracker ? await AslV3Tracker.create({
        signal: trackerStartup.signal,
        onFrame: (frame, trackingMs) => {
          if (generation === cameraGenerationRef.current && !document.hidden) handleTrackedFrame(frame, trackingMs);
        },
        onError: (error, fatal) => {
          if (generation === cameraGenerationRef.current) handleTrackingError(error, fatal);
        },
      }) : await VisionEngine.create(message => {
        if (generation === cameraGenerationRef.current) setCameraMessage(message);
      });
      if (generation !== cameraGenerationRef.current) { engine.close(); return; }
      engineRef.current = engine;
      setVisionSource(engine.assetSource);
      cameraProgressRef.current = performance.now();
      setCameraState("active");
      setCameraMessage("Camera and vision models active");
      animationRef.current = requestAnimationFrame(frameLoopRef.current);
    } catch (error) {
      if (generation !== cameraGenerationRef.current) return;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      const name = error instanceof Error ? error.name : "";
      const permissionDenied = !loadingVision && (name === "NotAllowedError" || name === "PermissionDeniedError");
      setCameraState(permissionDenied ? "denied" : "error");
      setCameraMessage(error instanceof Error && error.message === NO_WEBGL
        ? "Hand tracking needs WebGL graphics, which are not available here. Update this browser, turn on graphics acceleration (hardware acceleration) in its settings and restart it, or use another browser or device."
        : loadingVision
        ? "The camera opened, but the tracking models could not load. Check your connection and start the camera again."
        : permissionDenied
        ? "Camera permission was denied. SignRelay cannot analyse video without it."
        : name === "NotFoundError" || name === "DevicesNotFoundError"
          ? "No camera was found. Connect or enable a camera, then start it again."
          : name === "NotReadableError" || name === "TrackStartError"
            ? "The camera is busy or unavailable. Close other apps using it, then start it again."
            : "The camera could not start. Check camera access in your browser and device settings, then try again.");
    } finally {
      if (generation === cameraGenerationRef.current) {
        cameraPendingRef.current = false;
        cameraStartupRef.current = null;
      }
    }
  }, [handleTrackedFrame, handleTrackingError, stopCamera]);

  const requestCamera = useCallback(() => requestCameraForLanguage(selected), [requestCameraForLanguage, selected]);

  const changeWorkspaceLanguage = (language: LanguageId) => {
    if (language === selected || !selectLanguage(language)) return;

    const enteringSpecialRecognizer = language === "rsl" || language === "bdsl";
    const leavingSharedRecognizer = selected !== "rsl" && selected !== "bdsl";
    const changesTracker = ASL_V3_ENABLED && (language === "asl" || selected === "asl");
    if (leavingSharedRecognizer && (enteringSpecialRecognizer || changesTracker)) {
      const resumeCamera = !enteringSpecialRecognizer && Boolean(engineRef.current || cameraPendingRef.current);
      stopCamera();
      if (resumeCamera) void requestCameraForLanguage(language);
    }
    setCandidate(null);
    setBufferSize(0);
    setRecognitionFeedback("");
    setRecognitionUnavailable(false);
    setRecognitionState("listening");
  };

  useEffect(() => {
    let away: number | undefined;
    const resume = () => {
      resetRecognition();
      // Nothing is analysed while the page is hidden, so the camera has no reason to stay on for long.
      window.clearTimeout(away);
      if (document.hidden && (engineRef.current || cameraPendingRef.current)) away = window.setTimeout(() => {
        if (!document.hidden) return;
        stopCamera();
        setCameraMessage(HIDDEN_CAMERA_MESSAGE);
      }, HIDDEN_CAMERA_MS);
      cameraProgressRef.current = performance.now();
      if (document.hidden) {
        if (captureStateRef.current !== "saving") captureGenerationRef.current++;
        if (captureStateRef.current === "countdown" || captureStateRef.current === "recording") {
          captureStateRef.current = "idle";
          captureFramesRef.current = [];
          setCalibrationState("idle");
          setCalibrationMessage("Recording interrupted. Start a new example when you are ready.");
        }
      }
      const video = videoRef.current;
      if (document.hidden || !engineRef.current || !video?.paused) return;
      const generation = cameraGenerationRef.current;
      void video.play().catch(() => {
        if (generation !== cameraGenerationRef.current) return;
        stopCamera();
        setCameraState("error");
        setCameraMessage("Camera playback was interrupted. Start the camera again to resume.");
      });
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pagehide", stopCamera);
    return () => {
      window.clearTimeout(away);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pagehide", stopCamera);
    };
  }, [resetRecognition, stopCamera]);

  const enterWorkspace = ({ startCamera, introduce = false, language = selected }: { startCamera: boolean; introduce?: boolean; language?: LanguageId }) => {
    if (!entriesRef.current.length) sessionStartedRef.current = currentTime();
    const generation = ++cameraGenerationRef.current;
    const record = loadGuide();
    // Until it is finished once, the introduction comes first. Nothing starts the camera behind it.
    const first = record === "due" || (record !== null && record.status === "started");
    let opening: GuideState | null = null;
    if (record !== null && record !== "due" && record.status === "started") {
      opening = { ...record.progress, step: resumeStep(record.progress, language), replay: false, resumed: record.progress.step !== "intro" };
    } else if (first || introduce) opening = { ...GUIDE_START, replay: !first, resumed: false };
    // RSL and Bangla use their own clip-capture components and cameras.
    const ownCamera = language === "rsl" || language === "bdsl";
    void changeView(() => {
      flushSync(() => { if (opening) seedExamples(opening.step); setPanel("transcript"); setGuide(opening); setStep("workspace"); });
      window.scrollTo(0, 0);
    }).then(() => {
      if (opening || ownCamera || !startCamera || generation !== cameraGenerationRef.current) return;
      void requestCameraForLanguage(language);
    });
  };
  const beginTranslation = () => enterWorkspace({ startCamera: true });

  // ---- Introduction. It drives the same camera, suggestion and transcript. ----
  const openGuide = () => {
    setSettingsOpen(false);
    setSelectedEntry(null);
    setEditingId(null);
    void changeView(() => flushSync(() => setGuide({ ...GUIDE_START, withoutCamera: false, replay: true, resumed: false })));
  };
  // Editing and speech need words to act on. Someone who added none, or came
  // back after a reload, gets two that are marked as examples.
  const seedExamples = (next: GuideProgress["step"]) => {
    if ((next === "transcript" || next === "voice") && !entriesRef.current.length) updateEntries(["Hello", "Friend"].map(exampleEntry));
  };
  const showGuideStep = (next: GuideState) => {
    if (!next.replay) saveGuide({ status: "started", progress: { step: next.step, purpose: next.purpose, withoutCamera: next.withoutCamera } });
    if (next.step === "practice") resetRecognition();
    const update = () => {
      if (next.step === "practice") {
        const word = PRACTICE[selected]?.includes(practiceWord) ? practiceWord : PRACTICE[selected]?.[0] ?? "Hello";
        setPracticeWord(word);
        setExampleWord(next.withoutCamera ? word : null);
      } else setExampleWord(null);
      seedExamples(next.step);
      setSelectedEntry(null);
      setGuide(next);
    };
    // Shared-element changes only while no camera is running: a page snapshot
    // must never cost recognition a frame.
    if (cameraState === "idle") void changeView(() => flushSync(update)); else update();
  };
  const finishGuide = () => {
    if (!guide) return;
    if (!guide.replay) saveGuide({ status: "completed" });
    // A sign made while reading the introduction is not something to decide on now.
    resetRecognition();
    updateEntries(entriesRef.current.filter(entry => !isExample(entry)));
    resetUndo();
    setExampleWord(null);
    setSelectedEntry(null);
    const { purpose, step: last } = guide;
    void changeView(() => flushSync(() => {
      setPanel(purpose === "teach" && last !== "clip" ? "signs" : "transcript");
      setGuide(null);
    })).then(() => cameraHeadingRef.current?.focus({ preventScroll: true }));
  };
  const moveGuideBy = (by: 1 | -1) => {
    if (!guide) return;
    const next = moveGuide(guide, selected, by);
    if (next === "finished") { finishGuide(); return; }
    showGuideStep({ ...guide, step: next, resumed: false });
  };
  const choosePurpose = (purpose: Purpose) => {
    if (!guide) return;
    changeSettings({ autoSpeak: purpose === "speak" });
    setGuide({ ...guide, purpose });
    if (!guide.replay) saveGuide({ status: "started", progress: { step: guide.step, purpose, withoutCamera: guide.withoutCamera } });
  };
  const continueWithoutCamera = () => {
    if (!guide) return;
    stopCamera();
    const without = { ...guide, withoutCamera: true, step: "camera" as const, resumed: false };
    const next = moveGuide(without, selected, 1);
    if (next !== "finished") showGuideStep({ ...without, step: next });
  };
  const leaveGuide = () => {
    if (guide?.replay) finishGuide(); else returnHome();
  };
  // Turning the camera on is the answer to the camera step, so move on.
  const guideStep = guide?.step;
  const guideWaitsForCamera = guideStep === "camera" && !guide?.withoutCamera;
  const advanceRef = useRef<() => void>(() => {});
  useEffect(() => { advanceRef.current = () => moveGuideBy(1); });
  useEffect(() => {
    if (!guideWaitsForCamera || cameraState !== "active") return;
    const timer = window.setTimeout(() => advanceRef.current(), 650);
    return () => window.clearTimeout(timer);
  }, [guideWaitsForCamera, cameraState]);

  // Pressing Start removes the button that had focus. Continue at the camera,
  // where Enter accepts a suggestion instead of pressing Pause.
  const inWorkspace = step === "workspace";
  useEffect(() => {
    if (inWorkspace && !guideStep && cameraState === "active" && (!document.activeElement || document.activeElement === document.body)) cameraHeadingRef.current?.focus({ preventScroll: true });
  }, [inWorkspace, guideStep, cameraState]);

  // Links into the translator: /#translator, /#tour (the introduction) and
  // ?lang=<id> (from the languages page). The URL is tidied afterwards so a
  // repeated click fires again; other parameters such as ?perf are kept.
  useEffect(() => {
    urlEntryRef.current = () => {
      const url = new URL(window.location.href);
      const requested = url.searchParams.get("lang");
      const hash = url.hash;
      const stored = step === "welcome" ? loadLanguage() : null;
      if (!requested && hash !== "#translator" && hash !== "#tour") {
        if (stored && stored !== selected && isLanguageAvailable(stored)) selectLanguage(stored);
        return;
      }
      url.searchParams.delete("lang");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      const language: LanguageId = isLanguageId(requested) && isLanguageAvailable(requested) ? requested
        : stored && isLanguageAvailable(stored) ? stored : selected;
      if (language !== selected) {
        if (step === "workspace") changeWorkspaceLanguage(language);
        else if (!selectLanguage(language)) return;
        if (step === "workspace") {
          if (hash === "#tour") openGuide();
          return;
        }
      }
      if (step === "workspace") {
        if (hash === "#tour") openGuide();
        return;
      }
      enterWorkspace({ startCamera: false, introduce: hash === "#tour", language });
    };
  });
  useEffect(() => {
    const open = () => urlEntryRef.current();
    const timer = window.setTimeout(open, 0);
    window.addEventListener("hashchange", open);
    return () => { window.clearTimeout(timer); window.removeEventListener("hashchange", open); };
  }, []);

  const recordCalibration = useCallback(async () => {
    if (captureStateRef.current !== "idle" && captureStateRef.current !== "saved" && captureStateRef.current !== "error") return;
    const captureGeneration = ++captureGenerationRef.current;
    if (!engineRef.current) await requestCamera();
    if (captureGeneration !== captureGenerationRef.current) return;
    if (!engineRef.current) {
      setCalibrationState("error");
      setCalibrationMessage("Start the camera before recording a personal sign example.");
      return;
    }

    captureStateRef.current = "countdown";
    if (useAslV3) resetRecognition();
    setCalibrationState("countdown");
    setCalibrationMessage(`Get ready to sign ${calibrationWord.text}.`);
    for (let value = 3; value >= 1; value -= 1) {
      setCountdown(value);
      await wait(700);
      if (!engineRef.current || captureGeneration !== captureGenerationRef.current) return;
    }

    captureFramesRef.current = [];
    captureStateRef.current = "recording";
    setCalibrationState("recording");
    setCalibrationMessage(`Signing ${calibrationWord.text}. Complete the full movement.`);
    await wait(3000);
    if (!engineRef.current || captureGeneration !== captureGenerationRef.current) return;

    captureStateRef.current = "saving";
    setCalibrationState("saving");
    const validFrames = calibrationFrames(captureFramesRef.current);
    if (!validFrames.length) {
      captureStateRef.current = "error";
      setCalibrationState("error");
      setCalibrationMessage("Not enough hand movement was visible. Keep your hands in frame and try again.");
      return;
    }

    const createdAt = Date.now();
    const template: CalibrationTemplate = {
      id: `${calibrationWord.gloss}-${createdAt}-${Math.random().toString(36).slice(2, 7)}`,
      language: selected,
      gloss: calibrationWord.gloss,
      text: calibrationWord.text,
      createdAt,
      frames: prepareCalibrationSequence(validFrames),
    };

    try {
      await saveCalibrationTemplate(template);
      const updated = await loadCalibrationTemplates();
      setCalibrationTemplates(updated);
      if (captureGeneration !== captureGenerationRef.current) return;
      captureStateRef.current = "saved";
      setCalibrationState("saved");
      setCalibrationMessage(`${calibrationWord.text} is now active for ${model.shortName}. Record two or three examples for better consistency.`);
    } catch {
      if (captureGeneration !== captureGenerationRef.current) return;
      captureStateRef.current = "error";
      setCalibrationState("error");
      setCalibrationMessage("This browser could not save the example. Check private-browsing storage settings and try again.");
    }
  }, [calibrationWord, model.shortName, requestCamera, resetRecognition, selected, useAslV3]);

  const selectCustomWord = () => {
    const customWord = createCustomVocabularyEntry(customWordInput);
    if (!customWord) {
      setCalibrationState("error");
      setCalibrationMessage("Type a word or short phrase first. Letters, numbers, spaces, apostrophes and hyphens are supported.");
      return;
    }

    captureGenerationRef.current++;
    setCalibrationWord(customWord);
    setCustomWordInput("");
    captureStateRef.current = "idle";
    setCalibrationState("idle");
    setCalibrationMessage(`${customWord.text} is selected for ${model.shortName}. Record two or three examples for the most reliable match.`);
  };

  const removeCalibration = useCallback(async (gloss: string) => {
    const captureGeneration = ++captureGenerationRef.current;
    captureStateRef.current = "idle";
    captureFramesRef.current = [];
    setCalibrationState("idle");
    try {
      await deleteCalibrationGloss(gloss, selected);
      setCalibrationTemplates(await loadCalibrationTemplates());
      if (captureGeneration === captureGenerationRef.current) setCalibrationMessage("Personal examples removed for this word.");
    } catch {
      if (captureGeneration === captureGenerationRef.current) setCalibrationMessage("Personal examples could not be deleted. Check browser storage and try again.");
    }
  }, [selected]);

  const returnHome = () => {
    stopCamera();
    setSettingsOpen(false);
    updateEntries(entriesRef.current.filter(entry => !isExample(entry)));
    setExampleWord(null);
    setGuide(null);
    setStep("welcome");
    window.scrollTo(0, 0);
  };

  const pickWord = (word: AslVocabularyEntry) => {
    captureGenerationRef.current++;
    setCalibrationWord(word);
    captureStateRef.current = "idle";
    setCalibrationState("idle");
    setCalibrationMessage(calibrationCounts.get(word.gloss) ? `${word.text} is active. Add another example to improve consistency.` : `Record ${word.text} to activate it.`);
  };

  const clearTranscript = () => {
    const saved = saveSession({
      id: String(sessionStartedRef.current),
      language: selected,
      createdAt: sessionStartedRef.current,
      entries: entriesRef.current.filter(entry => !isExample(entry)),
    });
    if (!saved) { setStorageMessage("Could not save on this device. Your transcript has been kept here."); return; }
    speech.stop();
    setStorageMessage("");
    setEditingId(null);
    setSelectedEntry(null);
    updateEntries([]);
    resetUndo();
    setAnnouncement("");
    resetRecognition();
    sessionStartedRef.current = Date.now();
    setHistory(loadHistory());
    setTranscriptMessage("Transcript saved to this device's history and cleared.");
    // The pressed button is now disabled, which would drop keyboard focus.
    transcriptHeadingRef.current?.focus({ preventScroll: true });
  };

  // An edit that leaves no text removes the entry, so Speak and Copy never see blanks.
  const startEditing = (id: string) => {
    editStartRef.current = entriesRef.current;
    speech.hold(id);
    setEditingId(id);
  };
  const finishEditing = (id: string, { restoreFocus = false, cancel = false }: { restoreFocus?: boolean; cancel?: boolean } = {}) => {
    const before = editStartRef.current;
    const textOf = (list: TranscriptEntry[]) => list.find(item => item.id === id)?.text;
    const original = cancel && before ? textOf(before) : undefined;
    editStartRef.current = null;
    setEditingId(null);
    setSelectedEntry(null);
    updateEntries(entriesRef.current.flatMap((item) => {
      const text = (original ?? item.text).trim();
      return item.id !== id ? [item] : text ? [{ ...item, text }] : [];
    }));
    speech.sync(entriesRef.current);
    if (before && textOf(before) !== textOf(entriesRef.current)) rememberForUndo(before);
    if (restoreFocus) window.setTimeout(() => {
      const entry = [...document.querySelectorAll<HTMLElement>("[data-entry-id]")].find(element => element.dataset.entryId === id);
      (entry?.querySelector<HTMLElement>(".word") ?? transcriptHeadingRef.current)?.focus();
    }, 0);
  };

  const removeEntry = (entry: TranscriptEntry) => {
    rememberForUndo(entriesRef.current);
    setSelectedEntry(null);
    updateEntries(entriesRef.current.filter((item) => item.id !== entry.id));
    speech.sync(entriesRef.current);
    setTranscriptMessage(`Removed "${entry.text}".`);
    // The pressed button disappears; keep keyboard focus in the transcript.
    transcriptHeadingRef.current?.focus({ preventScroll: true });
  };

  const undo = () => {
    const previous = undoRef.current.pop();
    if (!previous) return;
    setCanUndo(undoRef.current.length > 0);
    setSelectedEntry(null);
    setEditingId(null);
    updateEntries(previous);
    speech.sync(previous);
    setTranscriptMessage("Last change undone.");
    if (!undoRef.current.length) transcriptHeadingRef.current?.focus({ preventScroll: true });
  };

  const copyTranscript = async () => {
    const text = entriesRef.current.map((entry) => entry.text).join(" ");
    try {
      await navigator.clipboard.writeText(text);
      setTranscriptMessage("Transcript copied.");
    } catch {
      setTranscriptMessage("Copying is not available here. Select the transcript text to copy it.");
    }
  };

  const clearAllLocalData = async () => {
    speech.stop();
    const localDataCleared = clearLocalSignRelayData();
    applyTheme("system");
    updateEntries([]);
    resetUndo();
    setSelectedEntry(null);
    setEditingId(null);
    setAnnouncement("");
    setTranscriptMessage("");
    setStorageMessage("");
    setHistory(localDataCleared ? [] : loadHistory());
    settingsRef.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
    sessionStartedRef.current = Date.now();
    captureGenerationRef.current++;
    captureStateRef.current = "idle";
    captureFramesRef.current = [];
    setCalibrationState("idle");
    resetRecognition();
    try {
      await clearCalibrationTemplates();
      setCalibrationTemplates([]);
      setPrivacyMessage(localDataCleared
        ? "Local transcripts, settings and personal signs were cleared from this browser. The introduction will be shown again next time."
        : "Personal signs were cleared, but some saved transcripts or settings could not be deleted. Clear this site's data in your browser settings.");
    } catch {
      setPrivacyMessage(localDataCleared
        ? "Transcripts and settings were cleared, but personal signs could not be deleted. Clear this site's data in your browser settings."
        : "Some local data could not be deleted. Clear this site's data in your browser settings.");
    }
  };

  const capability = capabilityStatus(selected);
  const lowLight = useLowLight(videoRef, cameraState === "active");
  const clipWorkspace = selected === "rsl" || (selected === "bdsl" && MODEL_ADAPTERS.bdsl.status === "experimental");

  const bar = (
    <WorkspaceBar selected={selected} guiding={guide ? (guide.replay ? "replay" : "first") : null} onHome={returnHome}
      onLanguage={changeWorkspaceLanguage} onHelp={openGuide} onSettings={() => setSettingsOpen(true)} onLeaveGuide={leaveGuide} />
  );
  const sheet = (
    <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={changeSettings}
      onTestVoice={() => speak([{ text: "This is how your words will sound." }])} onClearData={() => void clearAllLocalData()} privacyMessage={privacyMessage}
      onReplay={openGuide} onHome={returnHome}
      camera={clipWorkspace ? null : <>
        <dl className="readings">
          <div><dt>Camera</dt><dd><span className={`status-badge ${cameraState === "active" ? "active" : ""}`}>{cameraState === "active" ? "Active" : cameraMessage}</span></dd></div>
          {([["Person", detection.person], ["Hands", detection.hands], ["Face", detection.face], ["Upper body", detection.pose]] as const).map(([label, seen]) => (
            <div key={label}><dt>{label}</dt><dd>{seen ? "Detected" : "Not in view"}</dd></div>
          ))}
        </dl>
        {visionSource && <p className="field-hint">Hand tracking loaded {visionSource === "self-hosted" ? "from this site, so it does not depend on an external CDN" : "from the public CDN fallback"}.</p>}
        {perfMode && <p className="perf-readout" data-perf>{perfReadout || "Collecting timings…"}</p>}
        {perfMode && perfStages.length > 0 && (
          <p className="perf-readout" data-perf-stages>{perfStages.map(line => <span key={line.slice(0, 12)} style={{ display: "block" }}>{line}</span>)}</p>
        )}
      </>}
      about={<>
        <p><strong>{capability.headline}</strong> {capability.evidence}</p>
        <p>{model.status === "experimental" ? `${model.automaticVocabularyCount.toLocaleString()} automatic ${model.shortName} test signs · ${model.version}. This is an isolated-sign research model, not a validated continuous sign-language interpreter.` : model.status === "preparing" ? `No shared automatic ${model.shortName} model is installed. Recognition uses only the private signs you teach.` : `${model.vocabulary.length.toLocaleString()} ${model.shortName} starter labels are available to teach. Labels are not pre-trained translations.`} Personal examples store normalised landmarks, never camera video.</p>
      </>} />
  );

  if (step === "workspace" && clipWorkspace && !guide) {
    return (
      <div className="app-shell workspace-shell">
        {bar}
        <main className="workspace-page clip-workspace" id="main">
          {selected === "rsl" ? <RslRecognizer onBack={returnHome} /> : <BdslRecognizer onBack={returnHome} />}
        </main>
        {sheet}
      </div>
    );
  }

  if (step === "workspace") {
    const displayedCandidate = suggestion?.text ?? candidate;
    const status = recognitionStatus({ camera: cameraState, unavailable: recognitionUnavailable,
      handsVisible: detection.hands, motionReason: suggestion ? "ready" : motionReason, candidate: displayedCandidate, bufferSize });
    const checking = status.key === "checking-sign" && suggestionsShown;
    // Before there is a camera, the introduction shows a drawn hand in its place.
    const figure = Boolean(guide) && cameraState === "idle"
      && (guide!.step === "intro" || guide!.step === "purpose" || guide!.step === "language" || guide!.step === "clip"
        || (guide!.withoutCamera && guide!.step !== "practice" && guide!.step !== "camera" && selected === "asl"));
    const demonstration = Boolean(guide?.withoutCamera) && guide?.step === "practice" && cameraState === "idle" && selected === "asl";
    const advice = lowLight ? "It is dark. Face a window or lamp."
      : !detection.person && !guide ? "Move into view." : null;
    const transcript = (
      <Transcript headingRef={transcriptHeadingRef} entries={entries} editingId={editingId} selectedId={selectedEntry} canUndo={canUndo}
        autoSpeak={settings.autoSpeak} message={transcriptMessage} storageMessage={storageMessage}
        onSelect={setSelectedEntry} onEdit={startEditing} onFinishEdit={finishEditing} onRemove={removeEntry} onUndo={undo}
        onChange={(id, text) => updateEntries(entriesRef.current.map(item => item.id === id ? { ...item, text } : item))}
        speaking={speaking} onSpeak={words => speak(words)} onStop={() => speech.stop()} onCopy={() => void copyTranscript()} onClear={clearTranscript}
        onAutoSpeak={on => changeSettings({ autoSpeak: on })} />
    );
    const signs = (
      <SignsPanel shortName={model.shortName} isAsl={selected === "asl"} compact={Boolean(guide)} word={calibrationWord} counts={calibrationCounts}
        state={calibrationState} message={calibrationMessage} cameraActive={cameraState === "active"} input={customWordInput} search={vocabularySearch}
        showSearch={showVocabularySearch} visible={visibleCalibrationVocabulary} total={filteredCalibrationVocabulary.length}
        onInput={setCustomWordInput} onChoose={selectCustomWord} onRecord={() => void recordCalibration()} onRemove={gloss => void removeCalibration(gloss)}
        onSearch={setVocabularySearch} onPick={pickWord} />
    );
    return (
      <div className="app-shell workspace-shell" data-guide={guide?.step}>
        {bar}
        <main className="workspace-page" id="main" data-asl-engine={selected === "asl" ? (useAslV3 ? "v3.1" : "engine-1") : undefined}>
          <div className="workspace-title sr-only"><h1>Live sign recognition</h1><p>{model.language}</p></div>
          <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
          <p className="sr-only" role="status" aria-live="polite">{checking && suggestion ? `Suggested: ${suggestion.text}. Press Enter to add it or Escape to dismiss it.` : ""}</p>
          <p className="sr-only" role="status" aria-live="polite">{cameraState === "active" ? "Camera on. Hand tracking is running." : cameraState === "idle" ? (cameraMessage === HIDDEN_CAMERA_MESSAGE ? cameraMessage : "Camera off.") : cameraMessage}</p>

          <section className="live" aria-labelledby="camera-title">
            <h2 id="camera-title" className="sr-only" ref={cameraHeadingRef} tabIndex={-1}>Camera</h2>
            {figure && <GuideFigure language={selected} />}
            <div className="live-camera" hidden={figure} data-quiet={(guide?.withoutCamera && !exampleWord) || undefined}>
              {demonstration && <DemonstrationStage word={practiceWord} />}
              <div className="stage-area" hidden={demonstration}>
                <Stage videoRef={videoRef} canvasRef={canvasRef} camera={cameraState} cameraMessage={cameraMessage} pausedWhileAway={cameraMessage === HIDDEN_CAMERA_MESSAGE} online={online} guided={Boolean(guide)}
                  showPoints={settings.showOverlay} onPoints={show => changeSettings({ showOverlay: show })} onStart={() => void requestCamera()} onStop={stopCamera}
                  advice={advice} recording={{ state: calibrationState, countdown, word: calibrationWord.text }}
                  framing={guide?.step === "position" ? (detection.person ? "found" : "waiting") : null} />
              </div>
              {perfMode && perfWarning && <p className="notice compact" role="status" data-perf-warning>{perfWarning}</p>}
              <RelayStrip trace={trace} live={cameraState === "active"} status={status} workerState={recognitionState}
                suggestion={exampleWord ?? (checking ? suggestion?.text ?? null : null)} tentative={checking && !suggestion ? displayedCandidate : null} example={Boolean(exampleWord)} added={cameraState === "active" ? recentWord : null}
                feedback={suggestion || cameraState !== "active" ? "" : usefulFeedback(recognitionFeedback, status.key)} unavailable={recognitionUnavailable}
                onAdd={exampleWord ? addExampleWord : addSuggestedWord} onDismiss={exampleWord ? () => setExampleWord(null) : dismissSuggestion}
                onRestart={() => workerRef.current?.restart()} />
            </div>
            {!guide && (
              <ResearchNote>
                <p>{ASL_ONLY && "This is the ASL demo build. Other language models are not included. "}<strong>{capability.headline}</strong> {capability.evidence}</p>
                <p className="language-note">{SIGN_LANGUAGE_NOTE}</p>
              </ResearchNote>
            )}
          </section>

          {guide ? (
            <Guide progress={guide} language={selected} resumed={guide.resumed} camera={cameraState} cameraMessage={cameraMessage}
              bodyInView={detection.person} handsInView={detection.hands} dark={lowLight} status={status.key} suggestion={suggestion?.text ?? null}
              entries={entries} practiceWord={practiceWord} onPracticeWord={word => { setPracticeWord(word); if (exampleWord) setExampleWord(word); }}
              onPurpose={choosePurpose} onNext={() => moveGuideBy(1)} onBack={() => moveGuideBy(-1)}
              onRestart={() => showGuideStep({ ...GUIDE_START, replay: guide.replay, resumed: false })}
              onCamera={() => { if (guide.withoutCamera) setGuide({ ...guide, withoutCamera: false }); void requestCamera(); }} onWithoutCamera={continueWithoutCamera}
              picker={<LanguagePicker idPrefix="guide-" selected={selected} onSelect={changeWorkspaceLanguage} />} transcript={transcript} signs={signs} />
          ) : (
            <section className="kept" aria-label="Your words and signs">
              <PanelTabs panel={panel} onChange={setPanel} saved={history.length} taught={trainedGlosses.size} />
              <div role="tabpanel" id="panel-transcript" aria-labelledby="tab-transcript" hidden={panel !== "transcript"}>{transcript}</div>
              <div role="tabpanel" id="panel-signs" aria-labelledby="tab-signs" hidden={panel !== "signs"}>{signs}</div>
              <div role="tabpanel" id="panel-history" aria-labelledby="tab-history" hidden={panel !== "history"}><HistoryPanel history={history} /></div>
            </section>
          )}
        </main>
        {sheet}
      </div>
    );
  }

  return (
    <div className="app-shell home-shell">
      <SiteHeader />
      <main id="main">
        {storageMessage && <p className="notice error page-notice" role="alert">{storageMessage}</p>}
        <Landing
          selected={selected}
          onSelect={selectLanguage}
          onStart={beginTranslation}
        />
      </main>
      <SiteFooter />
    </div>
  );
}

function PanelTabs({ panel, onChange, saved, taught }: { panel: Panel; onChange: (panel: Panel) => void; saved: number; taught: number }) {
  const tabs: { id: Panel; label: string; count: number }[] = [
    { id: "transcript", label: "Transcript", count: 0 }, { id: "signs", label: "My signs", count: taught }, { id: "history", label: "History", count: saved },
  ];
  return (
    <div className="panel-tabs" role="tablist" aria-label="Your words and signs">
      {tabs.map(({ id, label, count }, index) => (
        <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={panel === id} tabIndex={panel === id ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={event => {
            const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const next = tabs[(index + step + tabs.length) % tabs.length].id;
            onChange(next);
            document.getElementById(`tab-${next}`)?.focus();
          }}>{label}{count > 0 && <span className="tab-count" aria-label={`, ${count}`}>{count}</span>}</button>
      ))}
    </div>
  );
}

const currentTime = () => Date.now();

const exampleEntry = (text: string): TranscriptEntry => {
  const timestamp = Date.now();
  return { id: `example-${text}-${timestamp}`, text, gloss: text.toUpperCase(), confidence: 0, timestamp };
};

function wait(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
