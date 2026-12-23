# First signer trial: preparation

**Status: draft. Not approved. Nobody has been invited, and nobody should be until every box below is ticked.**

This folder and the page `/adapt-trial` prepare a small, voluntary trial of personal signs. The aim is to replace guesses from recorded datasets with evidence from people using the product.

| Document | For |
| --- | --- |
| [PARTICIPANT-INFORMATION.md](PARTICIPANT-INFORMATION.md) | People who are thinking about taking part |
| [CONSENT.md](CONSENT.md) | What they agree to |
| [PROTOCOL.md](PROTOCOL.md) | The person running the trial |

## Before anyone takes part

- [ ] The owner decides that the trial goes ahead, and names a responsible person.
- [ ] An ethics board, or whoever fills that role, reviews all three documents. Find out which rules apply where participants live. We have not taken legal advice.
- [ ] Deaf signers review the plan, the wording and the word list, and are paid for it.
- [ ] The information and the consent exist in ASL, signed by a fluent signer.
- [ ] Every [bracket] in the participant information is filled in.
- [ ] A decision is made about payment, and about where results files are kept, who can open them and when they are deleted.
- [ ] The page is tested on the phones and computers people will use. **It has not been tested on a real phone.**
- [ ] A rehearsal is run by the team.
- [ ] `TRIAL_APPROVED` in `lib/adapt/trial/consent.ts` is set to `true`, and `CONSENT_VERSION` gets a final name.

## How it is kept separate

- It is built only when `NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL=1` **and** `SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1` are set. The deploy script refuses such a build, so a public export can't contain it. Running a real trial needs a deliberate decision about hosting.
- It has its own database and storage key. A person's own signs are not read, copied or changed.
- Nothing outside `lib/adapt/trial`, `components/adapt/trial` and `app/adapt-trial` refers to it. A test checks this.
- The trial code has no way to send anything. A test looks for every browser function that could.
- Until it is approved, the page says so at the top of every step, and results files are marked `"rehearsal": true`.

## What the results file holds

Totals only: how often each kind of sign was answered right, wrong, with a question or not at all, the number of recordings and repeats, the typical waiting time, the five opinion scores, and the comment if the person ticked the box for it. No names, sign names, coordinates, dates, device details or order of answers.

**It is de-identified, not anonymous.** It describes one person, and whoever receives it knows who sent it. With few participants, a person could be recognised in published results, so only publish totals over everybody. The participant sees the whole file before deciding to share it.

## Try it

```bash
SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1 NEXT_PUBLIC_SIGNRELAY_ADAPT=1 NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL=1 npm run build
```

```bash
npm start
```

Then open `http://localhost:3000/adapt-trial`. The automated walk-through is `node tests/adapt-trial-smoke.mjs http://localhost:3000`.
