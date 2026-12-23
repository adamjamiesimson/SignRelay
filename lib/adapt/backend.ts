import { AdaptError, STORE_NAMES, type Change, type Snapshot, type StoreName } from "./types";

/** Everything the store needs from a database: one read and one atomic write. */
export interface Backend {
  readonly persistent: boolean;
  load(): Promise<Snapshot>;
  apply(change: Change): Promise<void>;
  /** Remove the whole database, including settings. */
  destroy(): Promise<void>;
  /** Let go of the database and of other tabs' messages. */
  close?(): void;
  /** Called when another tab changed the data. */
  onExternalChange?(listener: () => void): () => void;
}

export const DATABASE_NAME = "signrelay-adapt";
export const SCHEMA_VERSION = 1;

export class MemoryBackend implements Backend {
  readonly persistent = false;
  private data = new Map<StoreName, Map<string, unknown>>(STORE_NAMES.map(name => [name, new Map()]));
  async load() {
    return Object.fromEntries(STORE_NAMES.map(name => [name, [...this.data.get(name)!.values()].map(value => structuredClone(value))])) as Snapshot;
  }
  async apply(change: Change) {
    for (const name of STORE_NAMES) {
      const store = this.data.get(name)!;
      for (const id of change[name]?.delete ?? []) store.delete(id);
      for (const record of change[name]?.put ?? []) store.set(record.id, structuredClone(record));
    }
  }
  async destroy() { for (const store of this.data.values()) store.clear(); }
}

function storageError(error: unknown): AdaptError {
  if (error instanceof AdaptError) return error;
  const name = (error as { name?: string } | null)?.name;
  if (name === "QuotaExceededError") return new AdaptError("quota", "This browser's storage is full. Nothing was changed. Remove some examples or free up space, then try again.", { cause: error });
  if (name === "VersionError") return new AdaptError("newer-version", "Your personal signs were saved by a newer version of SignRelay. Reload the page to update.", { cause: error });
  return new AdaptError("unavailable", "This browser could not open or write personal sign storage.", { cause: error });
}

export class IndexedDbBackend implements Backend {
  readonly persistent = true;
  private database: IDBDatabase | null = null;
  private channel: BroadcastChannel | null;

  constructor(private name = DATABASE_NAME) { this.channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(name) : null; }

  private open() {
    if (this.database) return Promise.resolve(this.database);
    return new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try { request = indexedDB.open(this.name, SCHEMA_VERSION); } catch (error) { reject(storageError(error)); return; }
      request.onupgradeneeded = event => {
        // Add one `if (event.oldVersion < N)` step per schema change. Never rewrite old steps.
        if (event.oldVersion < 1) for (const name of STORE_NAMES) request.result.createObjectStore(name, { keyPath: "id" });
      };
      request.onsuccess = () => {
        const database = request.result;
        this.database = database;
        // Let another tab upgrade or delete the database instead of blocking it.
        database.onversionchange = database.onclose = () => { database.close(); if (this.database === database) this.database = null; };
        resolve(database);
      };
      request.onerror = () => reject(storageError(request.error));
      request.onblocked = () => reject(new AdaptError("unavailable", "Another SignRelay tab is using an older version. Close it and try again."));
    });
  }

  async load() {
    const database = await this.open();
    return new Promise<Snapshot>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAMES as StoreName[], "readonly");
      const requests = STORE_NAMES.map(name => [name, transaction.objectStore(name).getAll()] as const);
      transaction.oncomplete = () => resolve(Object.fromEntries(requests.map(([name, request]) => [name, request.result])) as Snapshot);
      transaction.onerror = transaction.onabort = () => reject(storageError(transaction.error));
    });
  }

  async apply(change: Change) {
    const names = STORE_NAMES.filter(name => change[name]?.put?.length || change[name]?.delete?.length);
    if (!names.length) return;
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(names, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(storageError(transaction.error));
      try {
        for (const name of names) {
          const store = transaction.objectStore(name);
          for (const id of change[name]?.delete ?? []) store.delete(id);
          for (const record of change[name]?.put ?? []) store.put(record);
        }
      } catch (error) { try { transaction.abort(); } catch { /* already finished */ } reject(storageError(error)); }
    });
    this.channel?.postMessage("changed");
  }

  close() {
    this.database?.close(); this.database = null;
    this.channel?.close(); this.channel = null;
  }

  async destroy() {
    this.database?.close();
    this.database = null;
    await deleteAdaptDatabase(this.name);
  }

  onExternalChange(listener: () => void) {
    const { channel } = this;
    channel?.addEventListener("message", listener);
    return () => channel?.removeEventListener("message", listener);
  }
}

/** Also used by the app-wide "Clear local data" control. Open stores release their handle and reload empty. */
export function deleteAdaptDatabase(name = DATABASE_NAME) {
  return new Promise<void>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try { request = indexedDB.deleteDatabase(name); } catch (error) { reject(storageError(error)); return; }
    request.onsuccess = () => {
      if (typeof BroadcastChannel === "function") { const channel = new BroadcastChannel(name); channel.postMessage("changed"); channel.close(); }
      resolve();
    };
    request.onerror = () => reject(storageError(request.error));
    // Deletion still completes once the other tab closes its connection, but do not claim success.
    request.onblocked = () => reject(new AdaptError("unavailable", "Another SignRelay tab is still using this data. Close it and delete again."));
  });
}
