export type SpokenWord = { id?: string; text: string };
export type SpeechProblem = "unavailable" | "failed";

export type Voice = { volume: number; rate: number; lang: string };
type Item = { words: SpokenWord[]; voice: Voice };

/** Speech is heard by other people and can't be taken back, so words wait here,
 * where they can still be removed or corrected, and not in the browser's queue. */
export class SpeechQueue {
  private playing: Item | null = null;
  private waiting: Item[] = [];
  private held: string | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly onSpeaking: (speaking: boolean) => void, private readonly onProblem: (problem: SpeechProblem) => void) {}

  /** Say this now, in place of anything playing or waiting. */
  replace(words: SpokenWord[], voice: Voice) { this.stop(); this.add(words, voice); }

  /** Say this after what is playing. */
  add(words: SpokenWord[], voice: Voice) {
    if (!words.some(word => word.text.trim())) return;
    if (!speech()) { this.onProblem("unavailable"); return; }
    this.waiting.push({ words, voice });
    this.next();
  }

  stop() {
    this.waiting = [];
    this.held = null;
    this.finish();
    try { speech()?.cancel(); } catch { /* Nothing is playing. */ }
  }

  /** Someone is correcting this word: it waits until they finish. */
  hold(id: string) { this.held = id; }

  /** Match the transcript: words no longer in it are not said, corrected words are said as corrected. */
  sync(entries: readonly { id: string; text: string }[]) {
    const now = new Map(entries.map(entry => [entry.id, entry.text]));
    this.held = null;
    this.waiting = this.waiting.map(item => ({ ...item, words: item.words.flatMap(word => {
      const text = word.id === undefined ? word.text : now.get(word.id);
      return text === undefined ? [] : [{ ...word, text }];
    }) })).filter(item => item.words.length);
    if (this.playing?.words.some(word => word.id !== undefined && now.get(word.id) !== word.text)) {
      this.finish();
      speech()?.cancel();
    }
    this.next();
  }

  private next() {
    const synthesis = speech(), item = this.waiting[0];
    if (!synthesis || !item || (this.playing && (synthesis.speaking || synthesis.pending)) || item.words.some(word => word.id !== undefined && word.id === this.held)) return;
    this.finish();
    this.waiting.shift();
    try {
      const utterance = new window.SpeechSynthesisUtterance(item.words.map(word => word.text).join(" "));
      Object.assign(utterance, item.voice);
      const done = () => { if (this.playing === item) { this.finish(); this.next(); } };
      let started = false, seconds = 0;
      utterance.onstart = () => { started = true; if (this.playing === item) this.onSpeaking(true); };
      utterance.onend = done;
      utterance.onerror = event => {
        if (this.playing === item && event.error !== "canceled" && event.error !== "interrupted") this.onProblem("failed");
        done();
      };
      this.playing = item;
      // Some browsers never report the end of an utterance. Ask, so that the next word is still said.
      // Without any voice, some never start, end or fail: then the person has to hear about it from the page.
      this.timer = setInterval(() => {
        seconds++;
        const idle = synthesis.speaking === false && !synthesis.pending, silent = !started && (idle || (seconds >= 3 && !synthesis.getVoices?.().length));
        if (silent) { this.onProblem("failed"); this.stop(); } else if (idle) done();
      }, 1000);
      synthesis.speak(utterance);
    } catch {
      this.finish();
      this.onProblem("failed");
    }
  }

  private finish() {
    clearInterval(this.timer);
    if (!this.playing) return;
    this.playing = null;
    this.onSpeaking(false);
  }
}

function speech() {
  return typeof window !== "undefined" && window.speechSynthesis && typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : null;
}

/** Whether the browser lists voices, but none for this language. Some list them late or not at all: then nobody knows. */
export function missingVoice(locale: string) {
  const voices = speech()?.getVoices?.() ?? [];
  const language = (tag: string) => tag.split(/[-_]/)[0].toLowerCase();
  return voices.length > 0 && !voices.some(voice => language(voice.lang) === language(locale));
}
