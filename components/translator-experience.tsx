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
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_SETTINGS,
  clearLocalSignRelayData,
  loadHistory,
  loadLanguage,
  loadSettings,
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
import { ADAPT_ENABLED } from "@/lib/adapt/flag";
import { GENERAL_HOLD_MS, GeneralGate } from "@/lib/adapt/general-gate";
import type { Observation } from "@/lib/adapt/session";
import { EXPERIMENTS_ENABLED, engineOptions, loadRecognitionMode, modeFor, saveRecognitionMode, type RecognitionMode } from "@/lib/recognition-mode";
import { insertInOrder, SuggestionQueue, type NewWord, type QueuedWord, type WordOption } from "@/lib/suggestion-queue";
import { calibrationFrames, prepareCalibrationSequence } from "@/lib/personalized-recognition";
import { AslV3Tracker } from "@/lib/asl-v3-tracker";
import { ASL_V31_TUNING_DEFAULT, ASL_V31_TUNINGS } from "@/lib/asl-v31-assets.mjs";
import { VisionEngine } from "@/lib/vision-engine";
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
// Personal learning is downloaded only by people who turn it on.
/** Stand-ins when that code cannot be downloaded: the page says so and the standard recogniser takes over. */
function PersonalUnavailable({ onChange }: { onChange: (personal: Personal | null) => void }) {
  useEffect(() => { onChange({ state: "failed", problem: "Reload the page to try again.", store: null, session: null, learn: async () => { throw new Error("Personal signs could not load"); } }); return () => onChange(null); }, [onChange]);
  return null;
}
function PersonalPanelUnavailable() {
  return <p className="calibration-message" role="alert">Your signs could not be opened. They are kept in this browser. Reload the page to try again.</p>;
}
const PersonalRecognition = ADAPT_ENABLED ? dynamic(() => import("./workspace/personal").then(module => module.PersonalRecognition, () => PersonalUnavailable), { ssr: false }) : null;
const PersonalSigns = ADAPT_ENABLED ? dynamic(() => import("./workspace/personal").then(module => module.PersonalSigns, () => PersonalPanelUnavailable), { ssr: false }) : null;
import type {
  CalibrationTemplate,
  DetectionStatus,
  VisionFrame,
  WorkerInput,
  WorkerMessage,
} from "@/lib/vision-types";
import { applyTheme } from "@/lib/theme";
import { claimTab, clearAllWords, forgetKeptWords, forgetOldWords, forgetWords, isPrivateSession, oldWords, openChannel, recoverWords, saveWords, setPrivateSession, wordsInThisTab } from "@/lib/session-words";
import { facingOf, listCameras, loadCameraChoice, nextCamera, openCamera, cameraName, saveCameraChoice, type Camera, type Facing } from "@/lib/camera";
import { forgetServiceWorker, keepLanguage, offlineLanguages, readInventory, registerServiceWorker, removeDownloads, savesData, storedBytes, type Inventory } from "@/lib/offline";
import { MotionTrace } from "@/lib/motion-trace";
import { missingVoice, SpeechQueue, type SpokenWord } from "@/lib/speech-queue";
import { GUIDE_START, PRACTICE, loadGuide, moveGuide, resumeStep, saveGuide, type GuideProgress, type Purpose } from "@/lib/onboarding";
import { changeView, flyWord, markFlight, type FlightStart } from "@/lib/word-flight";
import { SiteFooter, SiteHeader } from "./site-chrome";
import { Landing } from "./landing";
import { LanguagePicker } from "./language-picker";
import { WorkspaceBar } from "./workspace/bar";
import { EndSession } from "./workspace/end-session";
import { DemonstrationStage, Guide, GuideFigure } from "./workspace/guide";
import { HistoryPanel } from "./workspace/history";
import type { Personal } from "./workspace/personal";
import { RelayStrip, ResearchNote, type Note } from "./workspace/relay-strip";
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
/** What the general recogniser is for: its own answers, a second opinion for personal recognition, or nothing. */
type GeneralRole = "answers" | "signal" | "off";
/** A complete sign that matched nothing. It keeps its place in case the person names it. */
type Missed = { observation: Observation; order: number };
/** An answer this long after the movement ended belongs to the past. The recognition worker uses the same limit. */
const MAX_ANSWER_AGE_MS = 2500;
type GuideState = GuideProgress & { replay: boolean; resumed: boolean };

const DISCONNECTED = "The camera was disconnected or stopped by your device. Start the camera again to reconnect.";
/** ASL V3.1 learned from pictures this size, and larger ones only cost time. */
const cameraSize = (v3: boolean): MediaTrackConstraints => v3 ? { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
const HIDDEN_CAMERA_MS = 60_000;
const HIDDEN_CAMERA_MESSAGE = "The camera was turned off because this page was out of view.";

/** A camera that goes silent. The browser says so when another app or a call has taken it, and then it often comes back. */
const SILENT_CAMERA_MS = 8000, TAKEN_CAMERA_MS = 45000;
/** No frame loop for this long: the device slept or the browser froze the page. */
const SLEPT_MS = 3000;
/** Without a hand in view for this long, eight pictures a second are enough to notice one. */
const RESTING_AFTER_MS = 30_000, RESTING_INTERVAL_MS = 120;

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
  const [queue] = useState(() => new SuggestionQueue());
  const [review, setReview] = useState<{ words: readonly QueuedWord[]; current: QueuedWord | null }>({ words: [], current: null });
  const [missed, setMissed] = useState<Missed | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [chosenMode, setChosenMode] = useState<RecognitionMode>("standard");
  const [personal, setPersonal] = useState<Personal | null>(null);
  const [personalBusy, setPersonalBusy] = useState(false);
  const [bufferSize, setBufferSize] = useState(0);
  // Until the recogniser itself says that it is ready.
  const [preparing, setPreparing] = useState(true);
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
  /** Nothing from this visit is stored, and what is stored stays out of sight. */
  const [privately, setPrivately] = useState(false);
  const privateRef = useRef(false);
  const [ending, setEnding] = useState(false);
  const [homeMessage, setHomeMessage] = useState("");
  const [earlier, setEarlier] = useState<TranscriptSession | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [facing, setFacing] = useState<Facing | null>(null);
  const [cameraTaken, setCameraTaken] = useState(false);
  const cameraChoiceRef = useRef<Camera | null>(null);
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const downloadsRemovedRef = useRef(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraHeadingRef = useRef<HTMLHeadingElement>(null);
  const urlEntryRef = useRef<() => void>(() => {});
  const transcriptHeadingRef = useRef<HTMLHeadingElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineRef = useRef<VisionEngine | AslV3Tracker | null>(null);
  const workerRef = useRef<RecognitionSession | null>(null);
  const [gate] = useState(() => new GeneralGate<NewWord>());
  const personalRef = useRef<Personal | null>(null);
  const roleRef = useRef<GeneralRole>("answers");
  /** Someone is typing or teaching, so what their hands do now is not meant for the transcript. */
  const offersPausedRef = useRef(false);
  /** Movements behind the waiting words, for learning from a correction. In memory only. */
  const putAwayRef = useRef<QueuedWord[]>([]);
  const observationsRef = useRef(new Map<string, Observation>());
  const animationRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const lastLoopRef = useRef(0);
  const handsSeenRef = useRef(0);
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
  const middleSquareRef = useRef(false);
  const engineConfigRef = useRef<Extract<WorkerInput, { type: "templates" }> | null>(null);
  const captureFramesRef = useRef<VisionFrame[]>([]);
  const captureStateRef = useRef<CalibrationState>("idle");
  const entriesRef = useRef<TranscriptEntry[]>([]);
  // Presentation only: recent movement for the line, undo snapshots, and where
  // an accepted word starts its move into the transcript.
  const [trace] = useState(() => new MotionTrace());
  const undoRef = useRef<TranscriptEntry[][]>([]);
  const editStartRef = useRef<TranscriptEntry[] | null>(null);
  const flightRef = useRef<{ from: FlightStart | null; id: string } | null>(null);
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
  // One mode at a time decides which recogniser answers, so a sign can never be answered twice.
  // Learned signs are stored, so a private session does without them.
  const mode = privately && chosenMode === "personal" ? "standard" : modeFor(chosenMode, selected);
  const personalMode = mode === "personal" && PersonalRecognition !== null && selected !== "rsl" && selected !== "bdsl";
  // Adapt runs the same ASL model itself. In other languages it uses the general answer as a second opinion.
  const generalRole: GeneralRole = !personalMode || personal?.state === "failed" ? "answers" : useAslV3 ? "off" : "signal";
  const engineConfig = useMemo(() => ({ type: "templates" as const, language: selected, templates: generalRole === "signal" || privately ? [] : calibrationTemplates,
    aslEngine: useAslV3 ? "v3.1" as const : undefined, diagnostics: perfMode, ...engineOptions(mode) }), [calibrationTemplates, generalRole, mode, perfMode, privately, selected, useAslV3]);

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
  const showRecovered = useCallback((words: TranscriptSession) => {
    sessionStartedRef.current = words.createdAt;
    setSelected(words.language);
    setPracticeWord(PRACTICE[words.language]?.[0] ?? "Hello");
    entriesRef.current = words.entries;
    setEntries(words.entries);
    setTranscriptMessage("Your words are still here.");
  }, []);
  const selectedRef = useRef<LanguageId>("asl");
  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => {
    let gone = false;
    const timer = window.setTimeout(() => {
      const storedSettings = loadSettings();
      settingsRef.current = storedSettings;
      // Rendered at once: the address may ask for another language next, which
      // saves these words to the history under the language they belong to.
      flushSync(() => {
        setSettings(storedSettings);
        setChosenMode(loadRecognitionMode());
        setHistory(loadHistory());
        privateRef.current = isPrivateSession();
        setPrivately(privateRef.current);
        cameraChoiceRef.current = loadCameraChoice();
        if (!privateRef.current) setEarlier(oldWords());
        const words = privateRef.current ? null : wordsInThisTab();
        draftReadRef.current = true;
        if (words && isLanguageAvailable(words.language) && !entriesRef.current.length) showRecovered(words);
      });
      void readInventory().then(found => { if (!gone) setInventory(found); });
      if (!storedSettings.keepWords || privateRef.current) return;
      void recoverWords().then(words => {
        if (gone || !words || entriesRef.current.length || privateRef.current) return;
        // Someone has already gone on in another language: these words go where changing language puts them.
        if (words.language !== selectedRef.current && (workerRef.current || !isLanguageAvailable(words.language))) { if (saveSession(words)) { forgetWords(); setHistory(loadHistory()); } return; }
        showRecovered(words);
      });
    }, 0);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [showRecovered]);

  useEffect(() => {
    void loadCalibrationTemplates()
      .then(setCalibrationTemplates)
      .catch(() => setCalibrationMessage("Personal vocabulary storage is unavailable in this browser."));
  }, []);

  useEffect(() => {
    engineConfigRef.current = engineConfig;
    middleSquareRef.current = ASL_V31_TUNINGS[engineConfig.aslTuning ?? ASL_V31_TUNING_DEFAULT].middleSquare;
    const tracker = engineRef.current;
    if (tracker && "middleSquare" in tracker) tracker.middleSquare = middleSquareRef.current;
    workerRef.current?.postMessage(engineConfig);
  }, [engineConfig]);

  const showReview = useCallback(() => setReview({ words: queue.words, current: queue.head }), [queue]);
  /** Forget every word that has not been decided on. */
  const clearSuggestions = useCallback(() => {
    queue.clear();
    observationsRef.current.clear();
    setMissed(null);
    setCorrecting(false);
    setNote(null);
    showReview();
  }, [queue, showReview]);

  /** Start again with the next movement. Words that are already waiting stay. */
  const resetRecognition = useCallback(() => {
    const tracker = engineRef.current;
    if (tracker && "schedule" in tracker) tracker.reset();
    workerRef.current?.postMessage({ type: "reset" });
    personalRef.current?.session?.reset();
    gate.reset();
  }, [gate]);

  const updateEntries = useCallback((next: TranscriptEntry[]) => {
    entriesRef.current = next;
    setEntries(next);
  }, []);

  useEffect(() => {
    if (!draftReadRef.current || privately) return;
    saveWords({ id: String(sessionStartedRef.current), language: selected, createdAt: sessionStartedRef.current,
      entries: entries.filter(entry => !isExample(entry)) }, settings.keepWords);
  }, [entries, privately, selected, settings.keepWords]);

  const resetUndo = useCallback(() => { undoRef.current = []; setCanUndo(false); }, []);
  const rememberForUndo = useCallback((snapshot: TranscriptEntry[]) => {
    undoRef.current = [...undoRef.current.slice(-29), snapshot];
    setCanUndo(true);
  }, []);

  const changeSettings = (changes: Partial<SpeechSettings>) => {
    const next = { ...settingsRef.current, ...changes };
    settingsRef.current = next;
    if (changes.keepWords === false) forgetKeptWords();
    if (changes.keepWords) void claimTab().then(() => setSettings(next)); else setSettings(next);
    if (!privateRef.current) saveSettings(next);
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
    if (currentEntries.length && privateRef.current) {
      setStorageMessage("A private session does not save words. Clear them before you change language.");
      return false;
    }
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
    if (!privateRef.current) saveLanguage(language);
    setPracticeWord(PRACTICE[language]?.[0] ?? "Hello");
    // Nothing from the previous language's transcript may keep speaking.
    speech.stop();
    sessionStartedRef.current = Date.now();
    resetRecognition();
    clearSuggestions();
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

  /** The only way into the transcript, and the only place words are spoken automatically. */
  const appendWords = useCallback((added: { text: string; gloss: string; confidence: number; timestamp: number; source?: TranscriptEntry["source"]; order: number }[]) => {
    if (!added.length) return;
    rememberForUndo(entriesRef.current);
    const fresh = added.map(({ text, gloss, confidence, timestamp, source, order }): TranscriptEntry => ({ id: `${order}-${timestamp}`, text, gloss, confidence, timestamp, source, order }));
    updateEntries(fresh.reduce(insertInOrder, entriesRef.current));
    setTranscriptMessage("");
    setAnnouncement(`Confirmed: ${fresh.map(word => word.text).join(" ")}`);
    if (settingsRef.current.autoSpeak) speak(fresh, false);
  }, [rememberForUndo, speak, updateEntries]);

  /** Offer a recognised word for review, after the ones already waiting. */
  const offerWord = useCallback((word: NewWord, observation?: Observation) => {
    if (document.hidden || offersPausedRef.current) return false;
    const added = queue.add({ ...word, learnable: Boolean(observation) });
    if (!added) { setNote({ text: "Decide on these words first. New ones wait until there is room." }); return false; }
    if (observation) observationsRef.current.set(added.id, observation);
    stageCountsRef.current.shown++;
    setMissed(null);
    setNote(null);
    setAnnouncement(`To review: ${word.text}`);
    showReview();
    return true;
  }, [queue, showReview]);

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
      setPreparing(message.preparing === true);
      setRecognitionFeedback(message.feedback ?? "");
      setMotionReason(message.motionReason ?? null);
      if (message.diagnostics) diagnosticsRef.current = message.diagnostics;
      return;
    }
    // Confirmations from a stopped or replaced session never reach here:
    // RecognitionSession drops messages from before every reset.
    if (message.type === "suggestion") {
      stageCountsRef.current.received++;
      const { text, gloss, confidence, timestamp, source, candidates = [] } = message;
      const alternatives = candidates.filter(({ label }) => label !== gloss).slice(0, 3).map(({ label }): WordOption => ({ text: wordFromLabel(label), gloss: label, source }));
      if (!useAslV3 || !engineRef.current || !offerWord({ text, gloss, confidence, timestamp, source, alternatives })) stageCountsRef.current.ignored++;
    } else if (message.type === "confirmed" && (message.source === "personal" || !useAslV3)) {
      // These matchers compare overlapping moments, so one sign can be reported twice.
      if (isRecentDuplicate(queue.words.at(-1) ?? entriesRef.current.at(-1), message)) return;
      const { text, gloss, confidence, timestamp } = message;
      const word: NewWord = { text, gloss, confidence, timestamp, source: message.source ?? "model", alternatives: [] };
      if (roleRef.current !== "signal") { offerWord(word); return; }
      gate.hold(word, performance.now());
      window.setTimeout(() => {
        const unused = gate.release(performance.now());
        if (unused) offerWord(unused);
      }, GENERAL_HOLD_MS + 20);
    }
  }, [gate, offerWord, perfMode, queue, useAslV3]);

  // Personal recognition: one answer for each complete sign, reviewed like any other suggestion.
  const personalSession = personalMode && personal?.state !== "failed" ? personal?.session ?? null : null;
  useEffect(() => { personalRef.current = personalSession ? personal : null; roleRef.current = generalRole; }, [generalRole, personal, personalSession]);
  useEffect(() => {
    if (!personalSession) return;
    if (!useAslV3) personalSession.setGeneralSource(() => gate.read());
    return personalSession.onResult(observation => {
      const { decision } = observation.recognition;
      if (!engineRef.current || document.hidden || offersPausedRef.current || observation.at - observation.endedAt > MAX_ANSWER_AGE_MS) return;
      const { choice } = decision;
      if (decision.outcome === "none" || !choice) { setNote(null); setMissed({ observation, order: queue.takeOrder() }); return; }
      const option = ({ text, label, source }: typeof choice): WordOption => ({ text, gloss: label, source: source === "general" ? "model" : "personal" });
      gate.answer(performance.now());
      offerWord({ ...option(choice), confidence: choice.confidence ?? 0, timestamp: observation.at, alternatives: decision.alternatives.map(option),
        undecided: decision.outcome === "choose" }, observation);
    });
  }, [gate, offerWord, personalSession, queue, useAslV3]);
  const personalStore = personalMode ? personal?.store ?? null : null;
  const personalCount = useSyncExternalStore(personalStore?.subscribe ?? noSubscription, () => personalStore?.signs({ language: selected }).length ?? 0, () => 0);
  const personalTeaching = personalMode && personalBusy && (guide?.step === "signs" || (!guide && panel === "signs"));
  useEffect(() => { offersPausedRef.current = correcting || editingId !== null || personalTeaching; }, [correcting, editingId, personalTeaching]);

  const changeMode = (next: RecognitionMode) => {
    if (next === chosenMode) return;
    saveRecognitionMode(next);
    resetRecognition();
    clearSuggestions();
    setRecognitionUnavailable(false);
    setMotionReason(null);
    setRecognitionFeedback("");
    setChosenMode(next);
    // Signs deleted while learning was on are gone from the original panel too.
    if (chosenMode === "personal") void loadCalibrationTemplates().then(setCalibrationTemplates).catch(() => {});
  };

  /** Take the word out of the queue once. Null when it is no longer waiting. */
  const takeWord = (id: string) => {
    if (document.hidden) return null;
    const word = queue.take(id);
    if (!word) return null;
    observationsRef.current.delete(id);
    setCorrecting(false);
    setNote(null);
    showReview();
    return word;
  };
  const acceptWords = (words: QueuedWord[]) => {
    if (!words.length) return;
    const last = words[words.length - 1];
    flightRef.current = { from: words.length === 1 ? markFlight(document.querySelector<HTMLElement>(".candidate-bar .relay-word")) : null, id: `${last.order}-${last.timestamp}` };
    if (panel !== "transcript" && !guide) setPanel("transcript");
    stageCountsRef.current.added += words.length;
    if (settingsRef.current.autoSpeak) stageCountsRef.current.spoken += words.length;
    appendWords(words);
    setRecentWord(last.text);
    // Keep the focus on Add while another plain suggestion follows.
    if (!queue.head || isUndecided(queue.head)) transcriptHeadingRef.current?.focus({ preventScroll: true });
  };
  const addSuggestedWord = (option?: WordOption) => {
    const word = review.current && takeWord(review.current.id);
    if (word) acceptWords([{ ...word, ...option }]);
  };
  /** Everything the recogniser was sure about. Words it could not decide on stay for the person. */
  const addAllWords = () => acceptWords(review.words.filter(word => !isUndecided(word)).flatMap(word => takeWord(word.id) ?? []));
  const dismissSuggestion = () => {
    if (!review.current || !takeWord(review.current.id)) return;
    if (!queue.head) cameraHeadingRef.current?.focus({ preventScroll: true });
  };
  const learnFrom = (observation: Observation, text: string, accepted: Parameters<Personal["learn"]>[4] = null) => {
    const { store, session, learn } = personalRef.current ?? {};
    if (!store || !session || !learn) return;
    learn(store, session, observation, text, accepted).then(result => {
      if ("learned" in result) {
        setNote({ text: `Learned this movement as ${result.learned.text}.`, actions: [{ label: "Undo learning", run: () => {
          store.undoLastLearning().then(() => setNote({ text: "Undone. Nothing was learned from this correction." }), error => setNote({ text: messageOf(error) }));
        } }] });
      } else setNote({ text: `The word was corrected, but not learned. ${result.report.issues[0].message}`,
        actions: result.report.ok ? [{ label: "Learn it anyway", run: () => learnFrom(observation, text, result.report) }] : [] });
    }, error => setNote({ text: `The word was corrected, but not learned. ${messageOf(error)}` }));
  };
  const correctWord = (text: string, learn: boolean) => {
    const waiting = review.current;
    const observation = waiting ? observationsRef.current.get(waiting.id) : missed?.observation;
    const word = waiting ? takeWord(waiting.id) : missed && { order: missed.order, timestamp: missed.observation.at };
    if (!word) return;
    setCorrecting(false);
    setMissed(null);
    // Typed by the person, so it carries no recognition score.
    acceptWords([{ id: "", order: word.order, timestamp: word.timestamp, text, gloss: createCustomVocabularyEntry(text)?.gloss ?? text.toUpperCase(), confidence: 0, source: "personal", alternatives: [] }]);
    if (learn && observation) learnFrom(observation, text);
  };
  // The introduction without a camera: a labelled example, through the same decision.
  const addExampleWord = () => {
    if (!exampleWord) return;
    const entry = exampleEntry(exampleWord);
    flightRef.current = { from: markFlight(document.querySelector<HTMLElement>(".candidate-bar .relay-word")), id: entry.id };
    rememberForUndo(entriesRef.current);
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
    // Enter never chooses between words for the person.
    addRef.current = exampleWord ? addExampleWord : review.current && isUndecided(review.current) ? () => {} : () => addSuggestedWord();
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
    const flight = flightRef.current;
    flightRef.current = null;
    const word = flight?.from && document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(flight.id)}"] .relay-word`);
    if (flight?.from && word) flyWord(flight.from, word);
  }, [entries.length]);

  useEffect(() => {
    if (step !== "workspace" || generalRole === "off" || selected === "rsl" || (selected === "bdsl" && MODEL_ADAPTERS.bdsl.status === "experimental")) return;
    const worker = new RecognitionSession(
      () => new Worker("/workers/recognition.worker.js?v=asl-v3-1", { type: "module" }),
      handleWorkerMessage,
      status => {
        setRecognitionUnavailable(status.state === "failed");
        if (status.message) setRecognitionFeedback(status.message);
        if (status.state !== "running") {
          setCandidate(null);
          setBufferSize(0);
          setRecognitionState("listening");
        }
      },
    );
    if (engineConfigRef.current) worker.postMessage(engineConfigRef.current);
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
      setPreparing(true);
    };
  }, [step, selected, generalRole, handleWorkerMessage]);

  const stopCamera = useCallback(() => {
    cameraGenerationRef.current++;
    captureGenerationRef.current++;
    cameraPendingRef.current = false;
    cameraStartupRef.current?.abort();
    cameraStartupRef.current = null;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    lastLoopRef.current = 0;
    handsSeenRef.current = 0;
    engineRef.current?.close();
    engineRef.current = null;
    AslV3Tracker.discard();
    setCameraTaken(false);
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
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
    AslV3Tracker.discard();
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
    if (nextDetection.hands) handsSeenRef.current = performance.now();
    setDetection(current => current.person === nextDetection.person && current.hands === nextDetection.hands
      && current.face === nextDetection.face && current.pose === nextDetection.pose ? current : nextDetection);
    drawOverlay(frame);
    trace.pushFrame(frame, performance.now());
    if (captureStateRef.current === "recording") captureFramesRef.current.push(frame);
    else if (captureStateRef.current !== "countdown" && captureStateRef.current !== "saving") {
      workerRef.current?.postMessage({ type: "frame", frame });
      const watching = personalRef.current?.session, video = videoRef.current;
      if (watching) {
        const { reason } = watching.pushFrame(frame, video?.videoHeight ? video.videoWidth / video.videoHeight : undefined);
        if (!workerRef.current) { setMotionReason(reason); setRecognitionState(reason === "moving" ? "processing" : "listening"); }
      }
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
    if (lastLoopRef.current && now - lastLoopRef.current > SLEPT_MS) {
      // Give the camera time to wake up too, and do not join a movement from before with one from after.
      cameraProgressRef.current = now;
      if (engine) resetRecognition();
    }
    lastLoopRef.current = now;
    // A track can end without an "ended" event (stopped by script, some drivers,
    // revoked permission), and some browsers keep advancing the video clock.
    const tracks = streamRef.current?.getVideoTracks() ?? [];
    if (engine && tracks.length && tracks.every((track) => track.readyState === "ended")) {
      stopCamera();
      setCameraState("error");
      setCameraMessage(DISCONNECTED);
      return;
    }
    const taken = tracks.some(track => track.muted === true);
    setCameraTaken(taken);
    if (video && engine && !document.hidden) {
      if (video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) cameraProgressRef.current = now;
      if (now - cameraProgressRef.current >= (taken ? TAKEN_CAMERA_MS : SILENT_CAMERA_MS)) {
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

    // Nobody has signed for a while: look less often, to save the battery. The first hand brings the full rate back.
    handsSeenRef.current ||= now;
    if (now - handsSeenRef.current > RESTING_AFTER_MS && now - lastFrameRef.current < RESTING_INTERVAL_MS) {
      animationRef.current = requestAnimationFrame(frameLoopRef.current);
      return;
    }

    if ("schedule" in engine) {
      if (video.currentTime !== lastVideoTimeRef.current) {
        lastFrameRef.current = now;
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
  }, [handleTrackedFrame, handleTrackingError, resetRecognition, stopCamera]);

  useEffect(() => {
    frameLoopRef.current = runFrameLoop;
  }, [runFrameLoop]);

  /** Download and start what this language needs while the person is still reading or being asked for permission. */
  const prepareLanguage = useCallback((language: LanguageId) => {
    if (ASL_V3_ENABLED && language === "asl") AslV3Tracker.prepare();
    workerRef.current?.postMessage({ type: "prepare", timestamp: performance.now() });
  }, []);

  const refreshCameras = useCallback(async () => { const found = await listCameras(); setCameras(found); return found; }, []);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.addEventListener) return;
    const changed = () => void refreshCameras();
    devices.addEventListener("devicechange", changed);
    return () => devices.removeEventListener("devicechange", changed);
  }, [refreshCameras]);

  /** Show this camera's picture, and notice when it is gone. */
  const attachCamera = useCallback(async ({ stream, id, facing: side }: { stream: MediaStream; id: string | null; facing: Facing | null }) => {
    streamRef.current = stream;
    setCameraId(id);
    setFacing(side);
    for (const track of stream.getTracks()) track.addEventListener("ended", () => {
      if (streamRef.current !== stream) return; // Already replaced or let go.
      stopCamera();
      setCameraState("error");
      setCameraMessage(DISCONNECTED);
      void refreshCameras().then(left => {
        if (id && left.length && !left.some(camera => camera.id === id)) setCameraMessage(`${track.label ? `"${cameraName({ id, label: track.label }, 0)}"` : "The camera"} was disconnected. Start the camera again to use another one.`);
      });
    }, { once: true });
    if (!videoRef.current) throw new Error("Camera view was not ready");
    videoRef.current.srcObject = stream;
    await videoRef.current.play();
  }, [refreshCameras, stopCamera]);

  const switchingRef = useRef(false);
  /** Change camera while everything keeps running. Words stay; half a sign seen by the other camera does not. */
  const switchCamera = async (next: Camera) => {
    const previous = cameras.find(({ id }) => id === cameraId) ?? null;
    if (!privateRef.current) saveCameraChoice(next);
    cameraChoiceRef.current = next;
    if (cameraPendingRef.current) { stopCamera(); void requestCameraForLanguage(selected); return; }
    if (!engineRef.current || switchingRef.current || next.id === cameraId) return;
    switchingRef.current = true;
    const generation = cameraGenerationRef.current, size = cameraSize(useAslV3), current = () => generation === cameraGenerationRef.current;
    const old = streamRef.current;
    streamRef.current = null;
    old?.getTracks().forEach(track => track.stop()); // Phones open one camera at a time.
    setDetection(EMPTY_DETECTION);
    const openWith = async (camera: Camera | null) => {
      const opened = await openCamera(size, camera);
      if (!current()) { opened.stream.getTracks().forEach(track => track.stop()); return opened; }
      await attachCamera(opened);
      return opened;
    };
    try {
      let failed = false;
      const opened = await openWith(next).catch(async () => { failed = true; if (!current()) return null; cameraChoiceRef.current = previous; if (previous && !privateRef.current) saveCameraChoice(previous); return openWith(previous); });
      if (!current() || !opened) return;
      cameraProgressRef.current = pageTime();
      lastVideoTimeRef.current = -1;
      resetRecognition();
      setCandidate(null);
      trace.clear();
      const list = await refreshCameras(), at = list.findIndex(({ id }) => id === opened.id);
      const name = at < 0 ? "the camera" : cameraName(list[at], at);
      setAnnouncement(failed || opened.fellBack ? `That camera could not be used. Now using ${name}.` : `Now using ${name}.`);
      if (failed || opened.fellBack) setNote({ text: `That camera could not be used. Now using ${name}.` });
    } catch {
      if (!current()) return;
      stopCamera();
      setCameraState("error");
      setCameraMessage("The camera could not be changed. Start the camera again.");
    } finally { switchingRef.current = false; }
  };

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
    // Loading takes longest, so it does not wait for the answer to the browser's question.
    prepareLanguage(language);
    try {
      const opened = await openCamera(cameraSize(useV3Tracker), cameraChoiceRef.current);
      if (generation !== cameraGenerationRef.current) {
        opened.stream.getTracks().forEach(track => track.stop());
        return;
      }
      await attachCamera(opened);
      if (generation !== cameraGenerationRef.current) return;

      void refreshCameras();
      if (opened.fellBack) setNote({ text: "Your usual camera is not connected, so this is another one." });
      setCameraState("loading");
      setCameraMessage("Loading. The first time can take a minute.");
      loadingVision = true;
      const engine = useV3Tracker ? await AslV3Tracker.create({
        signal: trackerStartup.signal,
        onFrame: (frame, trackingMs) => {
          if (generation === cameraGenerationRef.current && !document.hidden) handleTrackedFrame(frame, trackingMs);
        },
        onError: (error, fatal) => {
          if (generation === cameraGenerationRef.current) handleTrackingError(error, fatal);
        },
      }) : await VisionEngine.create();
      if (generation !== cameraGenerationRef.current) { engine.close(); return; }
      engineRef.current = engine;
      if ("middleSquare" in engine) engine.middleSquare = middleSquareRef.current;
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
      setCameraMessage(loadingVision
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
  }, [attachCamera, handleTrackedFrame, handleTrackingError, prepareLanguage, refreshCameras]);

  // Allowed again in the browser's own settings: say so instead of leaving "blocked" on the screen.
  useEffect(() => {
    if (cameraState !== "denied" || !navigator.permissions?.query) return;
    let permission: PermissionStatus | null = null, gone = false;
    const changed = () => {
      if (!permission || permission.state === "denied") return;
      setCameraState("idle");
      setCameraMessage("Camera is off");
    };
    navigator.permissions.query({ name: "camera" as PermissionName }).then(found => { if (gone) return; permission = found; found.addEventListener("change", changed); }, () => { /* Not every browser can tell. */ });
    return () => { gone = true; permission?.removeEventListener("change", changed); };
  }, [cameraState]);

  // Storing the page for later never competes with starting the camera and the models.
  const starting = cameraState === "requesting" || cameraState === "loading" || (cameraState === "active" && preparing && generalRole !== "off" && !recognitionUnavailable);
  useEffect(() => {
    if (starting) return;
    let timer = 0;
    const register = () => { timer = window.setTimeout(registerServiceWorker, 3000); };
    if (document.readyState === "complete") register(); else window.addEventListener("load", register, { once: true });
    return () => { window.clearTimeout(timer); window.removeEventListener("load", register); };
  }, [starting]);

  // What this language was started with, for the next time without a connection. Later than recognition itself needs the line.
  useEffect(() => {
    if (cameraState !== "active" || preparing || !online) return;
    const timer = window.setTimeout(() => { if (!downloadsRemovedRef.current) void keepLanguage(selected).then(found => { if (found) setInventory(found); }); }, 8000);
    return () => window.clearTimeout(timer);
  }, [cameraState, online, preparing, selected]);
  // Someone in the introduction has read on as far as the camera: use the time.
  const guideAtCamera = guide?.step === "camera" && !guide.withoutCamera;
  useEffect(() => { if (guideAtCamera && !savesData()) prepareLanguage(selected); }, [guideAtCamera, prepareLanguage, selected]);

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
      // Whoever comes back to this tab starts with nothing left to confirm.
      // They are put away, not lost without a word.
      if (document.hidden) {
        const waiting = [...queue.words];
        clearSuggestions();
        if (waiting.length) putAwayRef.current = waiting;
      } else if (putAwayRef.current.length) {
        const words = putAwayRef.current;
        putAwayRef.current = [];
        setNote({ text: words.length === 1 ? `"${words[0].text}" was waiting when you left.` : `${words.length} words were waiting when you left.`,
          actions: [{ label: words.length === 1 ? "Bring it back" : "Bring them back", run: () => { setNote(null); for (const word of words) queue.add({ ...word, learnable: false }); showReview(); } }] });
      }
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
  }, [clearSuggestions, queue, resetRecognition, showReview, stopCamera]);

  const enterWorkspace = ({ startCamera, introduce = false, language = selected }: { startCamera: boolean; introduce?: boolean; language?: LanguageId }) => {
    if (!entriesRef.current.length) sessionStartedRef.current = currentTime();
    setHomeMessage("");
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
    if (next.step === "practice") { resetRecognition(); clearSuggestions(); }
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
    clearSuggestions();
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
    clearSuggestions();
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
    const saved = privately || saveSession({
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
    clearSuggestions();
    sessionStartedRef.current = Date.now();
    setHistory(loadHistory());
    setTranscriptMessage(privately ? "Words cleared. Nothing was saved." : "Transcript saved to this device's history and cleared.");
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

  const saveEarlier = () => {
    if (!earlier) return;
    if (!saveSession(earlier)) { setStorageMessage("Could not save on this device. The earlier words are still kept."); return; }
    forgetOldWords();
    setEarlier(null);
    setHistory(loadHistory());
    setTranscriptMessage("The earlier words are now in History.");
  };
  const deleteEarlier = () => {
    if (!forgetOldWords()) { setStorageMessage("The earlier words could not be deleted. Clear this site's data in your browser settings."); return; }
    setEarlier(null);
    setTranscriptMessage("The earlier words were deleted.");
  };

  const startPrivateSession = () => {
    forgetWords();
    privateRef.current = true;
    setPrivately(true);
    setEarlier(null);
    if (panel !== "transcript") setPanel("transcript");
    setPrivacyMessage(setPrivateSession(true) ? "This is a private session. End it, or close the tab, when you are done." : "This is a private session until you reload the page.");
  };
  /** Camera off and every word of this visit gone, on the screen, in storage and in line for the voice. */
  const endSession = async ({ save, everything }: { save: boolean; everything: boolean }) => {
    const words = entriesRef.current.filter(entry => !isExample(entry));
    if (save && words.length && !saveSession({ id: String(sessionStartedRef.current), language: selected, createdAt: sessionStartedRef.current, entries: words })) {
      setEnding(false);
      setStorageMessage("Could not save on this device, so the session is still open.");
      return;
    }
    const forgotten = forgetWords();
    privateRef.current = false;
    setPrivateSession(false);
    setPrivately(false);
    updateEntries([]);
    resetUndo();
    putAwayRef.current = [];
    setRecentWord(null);
    setSelectedEntry(null);
    setEditingId(null);
    setAnnouncement("");
    setTranscriptMessage("");
    setStorageMessage("");
    setPrivacyMessage("");
    sessionStartedRef.current = currentTime();
    setHistory(loadHistory());
    setSettings(loadSettings());
    settingsRef.current = loadSettings();
    returnHome();
    setEnding(false);
    const cleared = !everything || await clearAllLocalData();
    setHomeMessage(!forgotten || !cleared ? "The session has ended, but some data could not be deleted. Clear this site's data in your browser settings."
      : everything ? "Session ended. Everything SignRelay kept in this browser was deleted." : save ? "Session ended. Your words are in History on this device." : "Session ended. Its words were deleted.");
  };

  /** Not stored again by itself while this page is open. */
  const removeOffline = () => {
    downloadsRemovedRef.current = true;
    void removeDownloads().then(() => readInventory()).then(setInventory);
  };

  const clearAllLocalData = async () => {
    downloadsRemovedRef.current = true;
    speech.stop();
    const localDataCleared = [clearLocalSignRelayData(), clearAllWords(), await removeDownloads()].every(Boolean);
    await forgetServiceWorker();
    channelRef.current?.announce();
    privateRef.current = false;
    setPrivately(false);
    setEarlier(null);
    setInventory(null);
    cameraChoiceRef.current = null;
    putAwayRef.current = [];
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
    clearSuggestions();
    setChosenMode("standard");
    try {
      await clearCalibrationTemplates();
      setCalibrationTemplates([]);
      setPrivacyMessage(localDataCleared
        ? "Local transcripts, settings and personal signs were cleared from this browser. The introduction will be shown again next time."
        : "Personal signs were cleared, but some saved transcripts or settings could not be deleted. Clear this site's data in your browser settings.");
      return localDataCleared;
    } catch {
      setPrivacyMessage(localDataCleared
        ? "Transcripts and settings were cleared, but personal signs could not be deleted. Clear this site's data in your browser settings."
        : "Some local data could not be deleted. Clear this site's data in your browser settings.");
      return false;
    }
  };

  // Cleared in another tab: this one must not go on showing, or storing again, what was deleted there.
  const channelRef = useRef<ReturnType<typeof openChannel> | null>(null);
  const clearedElsewhereRef = useRef(() => {});
  useEffect(() => {
    clearedElsewhereRef.current = () => {
      speech.stop();
      forgetWords();
      updateEntries([]);
      resetUndo();
      clearSuggestions();
      setSelectedEntry(null);
      setEditingId(null);
      setHistory([]);
      setEarlier(null);
      setCalibrationTemplates([]);
      settingsRef.current = DEFAULT_SETTINGS;
      setSettings(DEFAULT_SETTINGS);
      setTranscriptMessage("Local data was cleared in another tab, so these words were removed too.");
    };
  });
  useEffect(() => {
    const channel = openChannel(() => clearedElsewhereRef.current());
    channelRef.current = channel;
    return () => channel.close();
  }, []);

  const offlineReady = useMemo(() => offlineLanguages(inventory), [inventory]);
  /** Null while there is a connection, when every language can be opened. */
  const reachable = online ? null : offlineReady;
  const otherCamera = nextCamera(cameras, cameraId);
  const capability = capabilityStatus(selected);
  const lowLight = useLowLight(videoRef, cameraState === "active");
  const clipWorkspace = selected === "rsl" || (selected === "bdsl" && MODEL_ADAPTERS.bdsl.status === "experimental");

  const bar = (
    <WorkspaceBar selected={selected} guiding={guide ? (guide.replay ? "replay" : "first") : null} onHome={returnHome}
      onLanguage={changeWorkspaceLanguage} onHelp={openGuide} onSettings={() => setSettingsOpen(true)} onEnd={() => setEnding(true)} privately={privately} reachable={reachable} onLeaveGuide={leaveGuide} />
  );
  const sheet = (
    <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={changeSettings}
      onTestVoice={() => speak([{ text: "This is how your words will sound." }])} onClearData={() => void clearAllLocalData()} privacyMessage={privacyMessage}
      onReplay={openGuide} onHome={returnHome}
      recognition={EXPERIMENTS_ENABLED && !clipWorkspace ? { mode: chosenMode, active: mode, onChange: changeMode, language: model.shortName } : null}
      privately={privately} onPrivate={startPrivateSession} onEnd={() => { setSettingsOpen(false); setEnding(true); }}
      offline={{ languages: offlineReady, bytes: storedBytes(inventory), onRemove: removeOffline }}
      cameras={clipWorkspace || cameras.length < 2 ? null : { list: cameras.map((camera, index) => ({ id: camera.id, name: cameraName(camera, index) })), current: cameraId,
        onChange: id => { const camera = cameras.find(item => item.id === id); if (camera) void switchCamera(camera); } }}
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

  const endDialog = <EndSession open={ending} onClose={() => setEnding(false)} words={entries.filter(entry => !isExample(entry)).length} privately={privately} onEnd={options => void endSession(options)} />;

  if (step === "workspace" && clipWorkspace && !guide) {
    return (
      <div className="app-shell workspace-shell">
        {bar}
        <main className="workspace-page clip-workspace" id="main">
          {selected === "rsl" ? <RslRecognizer onBack={returnHome} /> : <BdslRecognizer onBack={returnHome} />}
        </main>
        {sheet}
        {endDialog}
      </div>
    );
  }

  if (step === "workspace") {
    const current = suggestionsShown ? review.current : null;
    const displayedCandidate = review.current?.text ?? candidate;
    const status = recognitionStatus({ camera: cameraState, unavailable: recognitionUnavailable, preparing: preparing && generalRole === "answers",
      handsVisible: detection.hands, motionReason: review.current ? "ready" : motionReason, candidate: displayedCandidate, bufferSize });
    const checking = status.key === "checking-sign" && suggestionsShown;
    // Before there is a camera, the introduction shows a drawn hand in its place.
    const figure = Boolean(guide) && cameraState === "idle"
      && (guide!.step === "intro" || guide!.step === "purpose" || guide!.step === "language" || guide!.step === "clip"
        || (guide!.withoutCamera && guide!.step !== "practice" && guide!.step !== "camera" && selected === "asl"));
    const demonstration = Boolean(guide?.withoutCamera) && guide?.step === "practice" && cameraState === "idle" && selected === "asl";
    const advice = cameraTaken ? "Another app or a call is using the camera. It continues when that ends." : lowLight ? "It is dark. Face a window or lamp."
      : !detection.person && !guide ? "Move into view." : null;
    const transcript = (
      <Transcript headingRef={transcriptHeadingRef} entries={entries} editingId={editingId} selectedId={selectedEntry} canUndo={canUndo}
        privately={privately} earlier={earlier ? { count: earlier.entries.length, createdAt: earlier.createdAt, onSave: saveEarlier, onDelete: deleteEarlier } : null}
        autoSpeak={settings.autoSpeak} message={transcriptMessage} storageMessage={storageMessage}
        onSelect={setSelectedEntry} onEdit={startEditing} onFinishEdit={finishEditing} onRemove={removeEntry} onUndo={undo}
        onChange={(id, text) => updateEntries(entriesRef.current.map(item => item.id === id ? { ...item, text } : item))}
        speaking={speaking} onSpeak={words => speak(words)} onStop={() => speech.stop()} onCopy={() => void copyTranscript()} onClear={clearTranscript}
        onAutoSpeak={on => changeSettings({ autoSpeak: on })} />
    );
    const signs = privately ? (
      <p className="calibration-message">Signs you teach are stored on this device, so a private session does without them.</p>
    ) : personalMode && PersonalSigns ? (
      personal ? <PersonalSigns personal={personal} language={selected} cameraReady={cameraState === "active" && (Boolean(guide) || panel === "signs")} compact={Boolean(guide)}
        onStartCamera={() => void requestCamera()} onBusy={setPersonalBusy} /> : <p className="calibration-message" role="status">Opening your signs…</p>
    ) : (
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
          <p className="sr-only" role="status" aria-live="polite">{cameraState === "active" ? "Camera on. Hand tracking is running." : cameraState === "idle" ? (cameraMessage === HIDDEN_CAMERA_MESSAGE ? cameraMessage : "Camera off.") : cameraMessage}</p>

          <section className="live" aria-labelledby="camera-title">
            <h2 id="camera-title" className="sr-only" ref={cameraHeadingRef} tabIndex={-1}>Camera</h2>
            {figure && <GuideFigure language={selected} />}
            <div className="live-camera" hidden={figure} data-quiet={(guide?.withoutCamera && !exampleWord) || undefined}>
              {demonstration && <DemonstrationStage word={practiceWord} />}
              <div className="stage-area" hidden={demonstration}>
                <Stage videoRef={videoRef} canvasRef={canvasRef} camera={cameraState} cameraMessage={cameraMessage} pausedWhileAway={cameraMessage === HIDDEN_CAMERA_MESSAGE} online={online} ready={offlineReady.includes(selected)} language={model.shortName} facing={facing}
                  onSwitch={otherCamera && !clipWorkspace ? { label: switchLabel(cameras, cameraId, otherCamera), run: () => void switchCamera(otherCamera) } : null} guided={Boolean(guide)}
                  showPoints={settings.showOverlay} onPoints={show => changeSettings({ showOverlay: show })} onStart={() => void requestCamera()} onStop={stopCamera}
                  advice={advice} recording={{ state: calibrationState, countdown, word: calibrationWord.text }}
                  framing={guide?.step === "position" ? (detection.person ? "found" : "waiting") : null} />
              </div>
              {perfMode && perfWarning && <p className="notice compact" role="status" data-perf-warning>{perfWarning}</p>}
              <RelayStrip trace={trace} live={cameraState === "active"} status={status} workerState={recognitionState}
                words={current ? review.words : []} current={current} example={exampleWord} tentative={checking && !current ? displayedCandidate : null} added={cameraState === "active" ? recentWord : null}
                feedback={current || cameraState !== "active" ? "" : personalMode && personal?.state !== "ready" && generalRole !== "answers" ? "Loading recognition for your signs…" : personalTeaching ? "Signs go to My signs while you teach" : usefulFeedback(recognitionFeedback, status.key)} unavailable={recognitionUnavailable}
                note={note} missed={!current && suggestionsShown && missed !== null && cameraState === "active"} correcting={correcting} onCorrecting={setCorrecting}
                canLearn={Boolean(personalStore?.settings.correctionLearning) && personalSession !== null && Boolean(current ? current.learnable : missed)}
                knownWords={correcting ? personalStore?.signs({ language: selected }).map(sign => sign.text) ?? [...trainedGlosses].map(wordFromLabel) : []}
                onAdd={exampleWord ? addExampleWord : () => addSuggestedWord()} onPick={addSuggestedWord} onDismiss={exampleWord ? () => setExampleWord(null) : dismissSuggestion}
                onSelect={id => { queue.select(id); showReview(); }} onAddAll={addAllWords} onCorrect={correctWord}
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
              bodyInView={detection.person} handsInView={detection.hands} dark={lowLight} status={status.key} suggestion={review.current?.text ?? null}
              entries={entries} practiceWord={practiceWord} onPracticeWord={word => { setPracticeWord(word); if (exampleWord) setExampleWord(word); }}
              onPurpose={choosePurpose} onNext={() => moveGuideBy(1)} onBack={() => moveGuideBy(-1)}
              onRestart={() => showGuideStep({ ...GUIDE_START, replay: guide.replay, resumed: false })}
              onCamera={() => { if (guide.withoutCamera) setGuide({ ...guide, withoutCamera: false }); void requestCamera(); }} onWithoutCamera={continueWithoutCamera}
              picker={<LanguagePicker idPrefix="guide-" reachable={reachable} selected={selected} onSelect={changeWorkspaceLanguage} />} transcript={transcript} signs={signs} />
          ) : (
            <section className="kept" aria-label="Your words and signs">
              <PanelTabs panel={panel} onChange={setPanel} saved={privately ? 0 : history.length} taught={privately ? 0 : personalMode ? personalCount : trainedGlosses.size} />
              <div role="tabpanel" id="panel-transcript" aria-labelledby="tab-transcript" hidden={panel !== "transcript"}>{transcript}</div>
              <div role="tabpanel" id="panel-signs" aria-labelledby="tab-signs" hidden={panel !== "signs"}>{signs}</div>
              <div role="tabpanel" id="panel-history" aria-labelledby="tab-history" hidden={panel !== "history"}><HistoryPanel history={history} privately={privately} /></div>
            </section>
          )}
        </main>
        {sheet}
        {endDialog}
        {personalMode && PersonalRecognition && <PersonalRecognition language={selected} onChange={setPersonal} />}
      </div>
    );
  }

  return (
    <div className="app-shell home-shell">
      <SiteHeader />
      <main id="main">
        {storageMessage && <p className="notice error page-notice" role="alert">{storageMessage}</p>}
        {homeMessage && <p className="notice compact page-notice" role="status">{homeMessage}</p>}
        <Landing
          selected={selected}
          reachable={reachable}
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

/** Where the switch button goes, by side on a phone and by name elsewhere. */
function switchLabel(cameras: Camera[], currentId: string | null, next: Camera) {
  const side = facingOf(next.label), here = facingOf(cameras.find(({ id }) => id === currentId)?.label ?? "");
  return side && here && side !== here ? `Use the ${side === "environment" ? "back" : "front"} camera` : `Use ${cameraName(next, cameras.indexOf(next))}`;
}

const currentTime = () => Date.now();
const pageTime = () => performance.now();
const noSubscription = () => () => {};
const messageOf = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
const wordFromLabel = (label: string) => label.replace(/[-_]/g, " ").toLowerCase().replace(/(^|\s)\p{L}/gu, letter => letter.toUpperCase());
/** The person has to pick between words, so nothing may be added for them. */
const isUndecided = (word: QueuedWord) => Boolean(word.undecided && word.alternatives.length);

const exampleEntry = (text: string): TranscriptEntry => {
  const timestamp = Date.now();
  return { id: `example-${text}-${timestamp}`, text, gloss: text.toUpperCase(), confidence: 0, timestamp };
};

function wait(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
