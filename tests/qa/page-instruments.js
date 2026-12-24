// Runs in the page before the application. It records what the application does
// (camera tracks, workers, speech, requests) and, only where a check asks for
// it, replaces the recognition or tracking worker with a controlled one.
//
// A controlled worker says nothing about recognition accuracy. It exists to
// test what the interface does with a given sequence of worker messages.
(options => {
  const qa = window.__qa = { tracks: [], constraints: [], workers: [], heard: [], cut: [], announcements: [], frames: 0, frameTimes: [], trackingMs: [], errors: [] };
  addEventListener("error", event => qa.errors.push(String(event.message)));
  addEventListener("unhandledrejection", event => qa.errors.push(String(event.reason)));
  if (!options.firstRun) try { localStorage.setItem("signrelay.introduction.v1", JSON.stringify({ status: "completed", at: 1 })); } catch { /* storage check */ }

  // ---- Camera ----
  const devices = navigator.mediaDevices;
  if (devices) {
    // On the prototype: WebKit ignores a replacement on the object itself.
    const native = devices.getUserMedia.bind(devices);
    MediaDevices.prototype.getUserMedia = async constraints => {
      qa.constraints.push(constraints);
      if (qa.cameraError) throw new DOMException("Raised by a QA check", qa.cameraError);
      const stream = await native(constraints);
      qa.tracks.push(...stream.getTracks());
      return stream;
    };
  }

  // ---- Speech: a queue that behaves like the platform's, so a check can ask
  // what a listener would have heard rather than what was requested. ----
  if (options.speech !== "native") {
    const queue = []; let current = null;
    const next = () => {
      if (current || !queue.length) return;
      current = queue.shift();
      const utterance = current;
      qa.heard.push(utterance.text);
      utterance.onstart?.({ type: "start" });
      utterance.__timer = setTimeout(() => { current = null; utterance.onend?.({ type: "end" }); next(); }, qa.wordMs ?? 700);
    };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    const speech = {
      speak(utterance) { if (qa.speechFails) { setTimeout(() => utterance.onerror?.({ error: qa.speechFails }), 0); return; } queue.push(utterance); setTimeout(next, 0); },
      cancel() {
        const dropped = queue.splice(0);
        if (current) { clearTimeout(current.__timer); qa.cut.push(current.text); const was = current; current = null; was.onerror?.({ error: "interrupted" }); }
        for (const utterance of dropped) utterance.onerror?.({ error: "canceled" });
      },
      get speaking() { return Boolean(current); }, get pending() { return queue.length > 0; }, paused: false,
      getVoices: () => qa.voices ?? [{ name: "QA voice", lang: "en-US", localService: true, default: true }],
      addEventListener() {}, removeEventListener() {}, pause() {}, resume() {},
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: options.speech === "missing" ? undefined : speech });
    if (options.speech === "missing") { delete window.speechSynthesis; delete window.SpeechSynthesisUtterance; }
  }

  // ---- Workers ----
  const NativeWorker = window.Worker;
  const controlled = url => (options.recognition === "controlled" && url.includes("recognition.worker")) || (options.tracking === "controlled" && url.includes("asl-v3-tracker"));
  class ControlledWorker extends EventTarget {
    constructor(url) { super(); this.url = url; this.alive = true; this.onmessage = this.onerror = this.onmessageerror = null; qa.workers.push(this); }
    reply(data) { setTimeout(() => { if (!this.alive) return; this.onmessage?.({ data }); }, 0); }
    postMessage(message) {
      if (this.url.includes("asl-v3-tracker")) {
        if (message.type === "init") { this.role = message.role ?? "tracker"; this.reply({ type: "ready", delegate: "CPU" }); }
        if (message.type === "frame") {
          message.image?.close?.();
          if (qa.trackingError) { this.reply({ type: "error", id: message.id, message: qa.trackingError }); return; }
          this.reply({ type: "frame", id: message.id, trackingMs: 1, frame: { timestamp: message.timestamp, hands: typeof qa.hands === "function" ? qa.hands(message.timestamp) : qa.hands ?? [], face: [], pose: [], aslV3Features: new Float32Array(258).fill(NaN) } });
        }
        return;
      }
      this.session = message.session;
      if (message.type === "frame") { qa.frames++; if (!qa.recognitionStalls) this.reply({ type: "analysis", session: this.session, frameId: message.frameId, state: "listening", candidate: null, confidence: 0, bufferSize: 0 }); }
      else (qa.messages ??= []).push(message.type);
    }
    terminate() { this.alive = false; }
  }
  window.Worker = new Proxy(NativeWorker, { construct(target, [url, init]) {
    if (qa.failWorker && String(url).includes(qa.failWorker)) throw new Error("Raised by a QA check");
    if (controlled(String(url))) return new ControlledWorker(String(url));
    const worker = new target(url, init);
    worker.url = String(url); worker.alive = true; qa.workers.push(worker);
    const terminate = worker.terminate.bind(worker), post = worker.postMessage.bind(worker);
    worker.terminate = () => { worker.alive = false; terminate(); };
    worker.postMessage = (message, transfer) => {
      if (message?.session !== undefined) worker.session = message.session;
      if (message?.type === "init") worker.role = message.role ?? "tracker";
      if (message?.type === "frame" && worker.url.includes("recognition")) qa.frames++;
      post(message, transfer);
    };
    worker.addEventListener("message", ({ data }) => {
      if (data?.type === "frame" && data.trackingMs !== undefined) { qa.frameTimes.push(performance.now()); qa.trackingMs.push(data.trackingMs); if (qa.trackingMs.length > 5000) { qa.trackingMs.shift(); qa.frameTimes.shift(); } }
      if (data?.type === "ready") qa.delegate = data.delegate;
      if (data?.type === "error") qa.errors.push(`worker: ${data.message}`);
      if (data?.type === "suggestion") (qa.suggestions ??= []).push({ text: data.text, at: performance.now(), inferenceAt: data.timestamp });
    });
    return worker;
  } });
  /** Deliver a message as the live recognition worker would. */
  qa.emit = (text, { type = "suggestion", source = "model", session, timestamp = Date.now() } = {}) => {
    const worker = qa.workers.filter(w => w.alive && w.url.includes("recognition")).at(-1);
    if (!worker) throw new Error("No live recognition worker");
    worker.onmessage?.({ data: { type, source, text, gloss: text.toUpperCase(), confidence: 0.9, timestamp, session: session ?? worker.session } });
    return worker.session;
  };
  /** Let go of what has ended, so that a leak check measures the application and not this list. */
  qa.forget = () => { qa.workers = qa.workers.filter(w => w.alive); qa.tracks = qa.tracks.filter(t => t.readyState === "live"); };
  qa.alive = part => qa.workers.filter(w => w.alive && w.url.includes(part)).length;
  qa.liveTracks = () => qa.tracks.filter(t => t.readyState === "live").length;

  // ---- What a screen reader's live regions would be given ----
  const last = new WeakMap();
  new MutationObserver(() => {
    for (const node of document.querySelectorAll("[aria-live],[role=status],[role=alert]")) {
      const text = node.textContent.trim();
      if (text && last.get(node) !== text) qa.announcements.push(text);
      last.set(node, text);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
})(__OPTIONS__);
