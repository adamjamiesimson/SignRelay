import { downloadModelBytes } from "../model-download";

export type Pins = Readonly<Record<string, { bytes: number; sha256: string }>>;

/** Same-origin model files, checked against the hashes pinned in the repository. A changed file never runs. */
export async function fetchPinned<K extends string>(name: string, path: string, pins: Pins, files: readonly K[], signal = new AbortController().signal): Promise<Record<K, ArrayBuffer>> {
  const loaded = await Promise.all(files.map(async file => {
    const pin = pins[file], bytes = await downloadModelBytes(`${path}/${file}`, { maxBytes: pin.bytes, signal });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== pin.sha256) throw new Error(`${name} ${file} failed integrity verification`);
    return [file, bytes.buffer as ArrayBuffer] as const;
  }));
  return Object.fromEntries(loaded) as Record<K, ArrayBuffer>;
}
