"use client";

import { useEffect, useId, useState } from "react";
import { createBackup, isEncryptedBackup, MAX_BACKUP_BYTES, parseBackup } from "@/lib/adapt/backup";
import type { ImportReport, StorageUsage } from "@/lib/adapt/store";
import { LIMITS } from "@/lib/adapt/validate";
import { message, useAdapt, useEngineStatus } from "./adapt-provider";
import styles from "./adapt.module.css";

const megabytes = (bytes: number) => bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`;

/** On/off switches, profiles, backup, storage use and deletion. */
export function DataControls({ showSwitch = true }: { showSwitch?: boolean }) {
  const { store } = useAdapt();
  const status = useEngineStatus();
  const id = useId();
  const [notice, setNotice] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [profileName, setProfileName] = useState("");
  const [file, setFile] = useState<{ text: string; encrypted: boolean; name: string } | null>(null);
  const [filePassphrase, setFilePassphrase] = useState("");
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const revision = store.getRevision();
  useEffect(() => { let current = true; void store.usage().then(next => { if (current) setUsage(next); }); return () => { current = false; }; }, [store, revision]);
  const run = <T,>(task: Promise<T>, done: string | ((value: T) => string)) => { task.then(value => setNotice(typeof done === "string" ? done : done(value)), error => setNotice(message(error))); };

  const download = async () => {
    const text = await createBackup(store, passphrase || undefined);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `signrelay-signs-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setPassphrase("");
  };
  const restore = async (mode: "merge" | "replace") => {
    const backup = await parseBackup(file!.text, filePassphrase || undefined);
    const report = await store.importSigns(backup.signs, mode);
    setFile(null); setFilePassphrase("");
    return { report, rejected: backup.rejected };
  };
  const describe = ({ report, rejected }: { report: ImportReport; rejected: number }) => [`Imported ${report.examplesAdded} examples: ${report.signsAdded} new signs, ${report.signsMerged} already here.`,
    report.duplicatesSkipped && `${report.duplicatesSkipped} duplicates skipped.`, report.overLimit && `${report.overLimit} skipped because the sign was full.`, report.signsOverLimit && `${report.signsOverLimit} signs left out, because this trial holds ${store.signLimit} per language.`, rejected && `${rejected} damaged entries ignored.`].filter(Boolean).join(" ");

  return (
    <section className={styles.panel}>
      <h3>Personal recognition settings</h3>
      {status.state === "failed" && <p className={styles.muted} role="alert">Personal matching isn’t running: {status.problem} General recognition is unaffected.</p>}
      {!store.status.persistent && <p className={styles.muted} role="alert">This browser is blocking storage, so signs you teach will be lost when this page closes. Private windows often do this.</p>}
      {store.status.damagedRecords > 0 && <p className={styles.muted} role="alert">{store.status.damagedRecords} saved items are damaged and were skipped. The rest still work.</p>}
      {showSwitch && <label className={styles.check}><input type="checkbox" checked={store.settings.enabled} onChange={event => run(store.updateSettings({ enabled: event.target.checked }), event.target.checked ? "Personal recognition is on." : "Personal recognition is off. Your signs are kept.")} />
        Use my personal signs</label>}
      <label className={styles.check}><input type="checkbox" checked={store.settings.correctionLearning} onChange={event => run(store.updateSettings({ correctionLearning: event.target.checked }), event.target.checked ? "You can now choose to learn from a correction." : "Learning from corrections is off.")} />
        Let me add corrections as examples. SignRelay asks each time.</label>

      <h4>Profiles</h4>
      <p className={styles.muted}>Each profile keeps its own signs. Anyone using this browser can switch profile, so profiles are for convenience, not protection.</p>
      <div className={styles.row}>
        <label htmlFor={`${id}-profile`} className="sr-only">Active profile</label>
        <select id={`${id}-profile`} value={store.activeProfile.id} onChange={event => run(store.selectProfile(event.target.value), "Profile changed.")}>
          {store.profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </select>
        {store.profiles.length > 1 && <button type="button" className="button danger small" onClick={() => {
          if (window.confirm(`Delete the profile ${store.activeProfile.name} and all its signs? This cannot be undone.`)) run(store.deleteProfile(store.activeProfile.id), "Profile deleted.");
        }}>Delete profile</button>}
      </div>
      <form className={styles.row} onSubmit={event => { event.preventDefault(); run(store.createProfile(profileName).then(() => setProfileName("")), "Profile created."); }}>
        <label htmlFor={`${id}-new`} className="sr-only">New profile name</label>
        <input id={`${id}-new`} value={profileName} maxLength={LIMITS.profileName} placeholder="New profile name" autoComplete="off" onChange={event => setProfileName(event.target.value)} />
        <button type="submit" className="button secondary small" disabled={!profileName.trim()}>Add profile</button>
      </form>

      <h4>Backup</h4>
      <p className={styles.muted}>The file contains this profile’s words and hand-movement data. Anyone who opens it can read them unless you set a passphrase. A lost passphrase cannot be recovered.</p>
      <div className={styles.row}>
        <label htmlFor={`${id}-pass`} className="sr-only">Passphrase for the backup (optional)</label>
        <input id={`${id}-pass`} type="password" autoComplete="new-password" value={passphrase} placeholder="Passphrase (optional)" onChange={event => setPassphrase(event.target.value)} />
        <button type="button" className="button secondary small" onClick={() => run(download(), "Backup downloaded.")}>Download backup</button>
      </div>
      <label htmlFor={`${id}-file`}>Restore from a file
        <input id={`${id}-file`} type="file" accept="application/json,.json" onChange={event => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (!chosen) return;
          if (chosen.size > MAX_BACKUP_BYTES) { setNotice("This file is too large to be a SignRelay backup."); return; }
          void chosen.text().then(text => { setNotice(""); setFile({ text, encrypted: isEncryptedBackup(text), name: chosen.name }); });
        }} />
      </label>
      {file && (
        <div className={styles.row}>
          <span>{file.name}</span>
          {file.encrypted && <><label htmlFor={`${id}-open`} className="sr-only">Backup passphrase</label><input id={`${id}-open`} type="password" autoComplete="off" value={filePassphrase} placeholder="Backup passphrase" onChange={event => setFilePassphrase(event.target.value)} /></>}
          <button type="button" className="button primary small" onClick={() => run(restore("merge"), describe)}>Add to my signs</button>
          <button type="button" className="button danger small" onClick={() => { if (window.confirm(`Replace every sign in ${store.activeProfile.name} with this backup?`)) run(restore("replace"), describe); }}>Replace my signs</button>
          <button type="button" className="button ghost small" onClick={() => setFile(null)}>Cancel</button>
        </div>
      )}

      <h4>Storage</h4>
      {usage && <p className={styles.muted}>{usage.signs} signs and {usage.examples} examples use about {megabytes(usage.bytes)} in this browser{usage.quotaBytes ? ` (this site may use up to about ${megabytes(usage.quotaBytes)})` : ""}. No video is stored.
        {" "}The browser can remove this data if the device runs low on space or you clear site data, so keep a backup of signs you care about.</p>}
      {usage?.persisted === false && <button type="button" className="button ghost small" onClick={() => run(navigator.storage.persist(), granted => granted ? "The browser will keep this data unless you clear it." : "The browser declined. Keep a backup instead.")}>Ask the browser to keep it</button>}
      <div className={styles.row}>
        <button type="button" className="button danger small" onClick={() => { if (window.confirm(`Forget every sign in ${store.activeProfile.name}, in all languages? This cannot be undone.`)) run(store.resetProfile(), "This profile was reset."); }}>Reset this profile</button>
        <button type="button" className="button danger small" onClick={() => { if (window.confirm("Delete all personal learning data: every profile, sign, example and setting? This cannot be undone.")) run(store.deleteEverything(), "All personal learning data was deleted."); }}>Delete all personal data</button>
      </div>
      <p className={styles.status} role="status">{notice}</p>
    </section>
  );
}
