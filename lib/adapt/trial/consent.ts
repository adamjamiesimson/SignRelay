/**
 * What a participant agrees to, one statement at a time. The same words are in
 * docs/adapt/trial/CONSENT.md (a test keeps them equal). Raise the version when any of them changes:
 * an earlier agreement then no longer counts.
 *
 * DRAFT. Nobody has approved this trial. See docs/adapt/trial/README.md.
 */
export const CONSENT_VERSION = "draft-2";
/** Set only after the approvals listed in docs/adapt/trial/README.md. While false, every screen says so and every export is marked as a rehearsal. */
export const TRIAL_APPROVED: boolean = false;

export type ConsentId = "adult" | "read" | "voluntary" | "local" | "movement" | "delete";
export const CONSENT_ITEMS: readonly { id: ConsentId; text: string }[] = [
  { id: "adult", text: "I am 18 or older." },
  { id: "read", text: "I have read the participant information, or someone has signed or explained it to me, and my questions were answered." },
  { id: "voluntary", text: "I am taking part because I want to. I can stop at any time without giving a reason." },
  { id: "local", text: "I understand that my camera is used on this device only. No video is saved or sent." },
  { id: "movement", text: "I agree that this browser saves the positions of my hands, arms, shoulders and a few points on my head for the signs I teach, until the trial data is deleted. I understand that the way I move could identify me." },
  { id: "delete", text: "I understand that I can delete everything at any time, and that a results file I have already given to the researchers can only be removed by asking them." },
];

export type Consent = { version: string; at: number; agreed: ConsentId[] };
export const consentComplete = (agreed: Iterable<string>) => { const given = new Set(agreed); return CONSENT_ITEMS.every(item => given.has(item.id)); };
export const consentValid = (consent: Consent | null | undefined): consent is Consent => !!consent && consent.version === CONSENT_VERSION && Number.isFinite(consent.at) && Array.isArray(consent.agreed) && consentComplete(consent.agreed);
