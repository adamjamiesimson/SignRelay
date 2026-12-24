import type { Metadata } from "next";
import { InfoPage } from "@/components/info-page";
import { ADAPT_ENABLED } from "@/lib/adapt/flag";
import { EXPERIMENTS_ENABLED, RECOGNITION_KEY } from "@/lib/recognition-mode";
import { MEASUREMENT_ID } from "@/lib/analytics-consent";
import { CAMERA_KEY } from "@/lib/camera";
import { KEPT_KEY, MARK_KEY, PRIVATE_KEY, TAB_KEY, WORDS_KEY } from "@/lib/session-words";

export const metadata: Metadata = { title: "Privacy Policy", description: "How SignRelay handles camera processing, personal signs, saved transcripts, settings and optional analytics.", alternates: { canonical: "/privacy" } };

const STORAGE = [
  { name: "signrelay-personal-vocabulary", where: "IndexedDB", what: "Personal signs you teach: the word, its language, when it was recorded and 24 frames of normalised hand, selected face and upper-body landmark coordinates per example (at most three examples per word). No images or video.", kept: "Until you remove the word or clear local data" },
  // Listed only in builds that include SignRelay Adapt.
  ...(ADAPT_ENABLED ? [{ name: "signrelay-adapt", where: "IndexedDB", what: "Personal signs you teach or approve from a correction: the word or phrase, its language and kind, when and how each example was added, its hand and upper-body coordinates (no video, no face mesh) and a numeric summary used for matching. Also profile names, recent learning actions so you can undo them, and your personal-sign settings.", kept: "Until you delete the example, sign or profile, or clear local data" }] : []),
  { name: "signrelay.history.v1", where: "Local storage", what: "Up to eight saved transcripts: the words, the recognised labels, match scores, times and language. Saved when you choose Save & clear or change language with words on screen.", kept: "Until you clear local data; older sessions drop off after eight" },
  { name: WORDS_KEY, where: "Session storage (this tab)", what: "The transcript on screen, so that a reload does not lose it: the words, the recognised labels, match scores, times and language. Not written in a private session.", kept: "Until you close the tab, end the session, choose Save & clear, change language or clear local data. A browser that reopens closed tabs can bring it back" },
  { name: KEPT_KEY, where: "Local storage", what: "The same, only if you turn on Keep unsaved words after I close the tab. Off by default.", kept: "30 days at most, for up to eight tabs. Deleted as soon as you turn the setting off, end the session or clear local data" },
  { name: TAB_KEY, where: "Session storage (this tab)", what: "A random name for this tab, so that two tabs do not mix up their words. Only with the setting above.", kept: "Until you close the tab" },
  { name: MARK_KEY, where: "Local storage", what: "A random mark on stored words. Clearing local data removes it, so that words in a tab your browser reopens later are not shown again.", kept: "Until you clear local data" },
  { name: PRIVATE_KEY, where: "Session storage (this tab)", what: "That this tab is in a private session.", kept: "Until you end the session or close the tab" },
  { name: CAMERA_KEY, where: "Local storage", what: "The camera you chose, by the name and identifier your browser gives it. Written only when you change camera.", kept: "Until you clear local data" },
  { name: "signrelay.settings.v1", where: "Local storage", what: "Speech and display settings: Speak each word, volume, rate, whether landmarks are drawn and whether unsaved words are kept after you close the tab.", kept: "Until you clear local data" },
  { name: "signrelay.language.v1", where: "Local storage", what: "The sign language you last chose.", kept: "Until you clear local data" },
  ...(EXPERIMENTS_ENABLED ? [{ name: RECOGNITION_KEY, where: "Local storage", what: "The experimental recognition you chose, only if you chose one other than Standard.", kept: "Until you choose Standard or clear local data" }] : []),
  { name: "signrelay.introduction.v1", where: "Local storage", what: "Whether you finished the introduction and when. Until then: the step you reached, how you want to use SignRelay and whether you chose to continue without a camera.", kept: "Until you clear local data" },
  { name: "signrelay.theme.v1", where: "Local storage", what: "Light or dark, only if you choose one instead of following your device.", kept: "Until you clear local data or choose Match device" },
  { name: "signrelay.analytics-consent.v1", where: "Local storage", what: "Your analytics choice and when you made it. Written only when optional analytics is offered.", kept: "180 days, then you are asked again" },
  { name: "signrelay-app-…, signrelay-files", where: "Cache storage", what: "This site’s own pages, recognition models and tracking files, so that languages you have used also work without a connection. Nothing about you, your words or your signing.", kept: "Until a newer version replaces them, you choose Remove downloads or you clear local data" },
  { name: "_ga, _ga_<id>", where: "Cookies (Google)", what: "Google Analytics identifiers. Set only after you choose Allow.", kept: "Up to 180 days; removed when you turn analytics off" },
];

export default function PrivacyPage() {
  return <InfoPage eyebrow="Privacy policy · Effective 24 December 2026" title="Your signing stays on your device."
    intro="SignRelay is an independent research project. This policy explains, in plain language, what this version of the site processes, where it is kept and how to remove it."
    note={<p className="notice compact" role="note"><strong>Draft for owner and legal review.</strong> This text describes the software as built. It is not legal advice and makes no claim of certification or regulatory compliance.</p>}
    sections={[
      { title: "The short version", body: <ul>
        <li>Camera video is analysed in your browser and is never uploaded or recorded by SignRelay.</li>
        <li>There are no accounts. Saved transcripts, personal signs and settings are kept only in this browser, and you can delete them at any time.</li>
        <li>Words you have not saved stay in the open tab. They survive a reload, and closing the tab lets go of them, unless you ask to keep them longer.</li>
        <li>{MEASUREMENT_ID ? "Optional Google Analytics stays off unless you choose Allow. Signs, video and transcripts are never sent to it." : "This build has no analytics, advertising or tracking cookies."}</li>
        <li>Speech uses your browser or device voices, which may be online services.</li>
      </ul> },
      { title: "Who is responsible", body: <>
        <p>SignRelay is published by its project owner as an open research project on <a href="https://github.com/adamjamiesimson/SignRelay">GitHub</a>. Because SignRelay does not receive your camera video, transcripts or personal signs, it cannot view, export or delete them for you; they are under your control in your browser.</p>
        <p className="field-hint">Owner to confirm: the legal name and a contact address for privacy requests.</p>
      </> },
      { title: "Camera and on-device processing", id: "camera", body: <>
        <p>The camera starts only when you ask for it (Turn on camera in the introduction, Start camera, Retry camera, Start camera &amp; record, or Start signing once you have finished the introduction) and only after your browser has asked for your permission. SignRelay never requests your microphone.</p>
        <p>Each frame is analysed in the page and in background workers on your device. Hand-tracking models find hand, selected face and upper-body landmark points; recognition compares their movement with a language model or with your own examples. Frames and live landmarks are held in memory only while they are analysed; the short movement buffer is cleared when you pause the camera, switch language or leave the page. SignRelay does not identify people or build face profiles; face and body points are used only as sign context.</p>
        <p>The Russian and Bangla workspaces capture one short clip at a time in memory, analyse it on your device and discard it.</p>
      </> },
      { title: "What is stored in your browser", id: "storage", body: <>
        <p>These are all the items SignRelay itself stores. Everything except the analytics cookies is needed for a feature you use, and none of it is sent anywhere.</p>
        <div className="data-table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Item</th><th scope="col">Where</th><th scope="col">Purpose and contents</th><th scope="col">Kept</th></tr></thead>
          <tbody>{STORAGE.map(item => <tr key={item.name}>
            <td><code>{item.name}</code></td><td data-label="Where">{item.where}</td><td data-label="Contents">{item.what}</td><td data-label="Kept">{item.kept}</td>
          </tr>)}</tbody>
        </table></div>
        <p>Your browser also caches the site’s files and models in its normal HTTP cache, which it manages itself.</p>
        <p>Versions of SignRelay before December 2026 kept unsaved words in local storage without asking. If this browser still has such words, the translator says so and leaves it to you to move them to History or delete them.</p>
      </> },
      { title: "Shared devices", id: "shared", body: <>
        <p><strong>End session</strong>, in the bar above the translator and in Settings, turns the camera off and deletes the words on screen at once. Transcripts you saved, personal signs and settings stay unless you also choose to delete everything SignRelay kept in this browser.</p>
        <p><strong>Start a private session</strong>, in Settings, stores no words, transcripts or personal signs until you end it or close the tab, and keeps the ones already on the device out of sight. It does not hide them from someone who opens SignRelay in another tab.</p>
        <p>There are things a website cannot control. Most browsers can reopen a closed tab or a whole window together with its session storage, and unsaved words then come back; duplicating a tab copies them too. The browser’s own history shows that SignRelay was visited. Text you copy stays on the clipboard. A deleted file may be recoverable from the disk with special tools. On a device that is not yours, end the session, and use your browser’s own private or guest window where you can.</p>
      </> },
      { title: "Deleting your data", id: "deleting", body: <>
        <p>In the translator, open <strong>Settings</strong> and choose <strong>Clear local data</strong>. This removes saved transcripts, unsaved words in every open tab, personal signs, settings, your chosen language, camera and theme, introduction progress and offline downloads from this browser. Your analytics choice is kept so you are not asked again; change it under <strong>Cookie choices</strong> in the footer.</p>
        <p>You can also remove a single personal sign from My signs, or delete all of this site’s data in your browser’s settings. SignRelay cannot bring deleted data back, because it has no copy.</p>
      </> },
      { title: "Optional analytics", id: "analytics", body: <>
        <p><strong>{MEASUREMENT_ID ? "This build offers Google Analytics, off by default." : "Analytics is not configured in this build: no analytics script loads and no analytics cookies are set."}</strong></p>
        <p>When a measurement ID is configured, Google Analytics loads only after you choose Allow. It records page views using the page path only, without query strings, referring addresses, form contents, signs, video or transcripts, along with the standard browser details Google Analytics collects, such as screen size and language. Advertising features and Google signals are disabled. Google receives connection information such as your IP address and browser details and processes it under its own terms.</p>
        <p>Reject is as easy as Allow, and you can withdraw consent at any time under Cookie choices, which turns analytics off and deletes its cookies. If your browser sends Global Privacy Control or Do Not Track, analytics stays off and cannot be enabled.</p>
      </> },
      { title: "Hosting and model downloads", id: "hosting", body: <>
        <p>The site is served by Firebase Hosting (Google). As with any website, the host receives your IP address, browser details and the files requested, and may keep server logs under Google’s retention settings.</p>
        <p>Recognition models, label files and the tracking runtime are served from this site. If the site’s own copy of the hand-tracking runtime cannot load, the browser falls back to the same pinned files from jsDelivr and Google Cloud Storage, which then receive the same kind of connection information. No video, landmarks or transcripts are sent to any of these services.</p>
        <p>Links to GitHub and to model or dataset pages take you to those sites, which have their own policies.</p>
      </> },
      { title: "Spoken output", id: "speech", body: <p>Speak and Speak each word use your browser’s or operating system’s text-to-speech. Some voices run on your device; others are online services that receive the text being spoken. Speaking is off by default. Leave it off if you do not want to use those services; the transcript can still be read and copied.</p> },
      { title: "Limits you should know", id: "limits", body: <ul>
        <li>Data in browser storage is not encrypted by SignRelay. Anyone using the same browser profile can see it.</li>
        <li>Private or restricted browsing modes may block or discard storage; then nothing is remembered between visits.</li>
        <li>Some browsers delete a site’s storage by themselves. Safari does so after seven days of use without a visit to the site, and any browser may when the device runs out of space. Copy anything you must not lose.</li>
        <li>Only sign with, or point the camera at, other people with their permission.</li>
        <li>The optional <code>?perf</code> diagnostics show timings on screen only; nothing is stored or sent.</li>
      </ul> },
      { title: "Changes and questions", id: "changes", body: <p>Material changes will be reflected here with a new effective date. For general questions, use the <a href="https://github.com/adamjamiesimson/SignRelay">SignRelay repository</a>; never post transcripts, camera images or personal details in public issues.</p> },
    ]} />;
}
