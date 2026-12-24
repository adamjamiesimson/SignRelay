# Held-out evaluation protocol

Committed before any held-out signer was scored.

- **Question.** For a new signer who teaches a few recordings of their own signs, how much does Adapt help, and what does it break?
- **Recordings.** PopSign ASL v1.0, real phone recordings by Deaf signers. `cohort.json` lists the signers, words and URL hashes. It was chosen by a fixed hash rule in `build_cohort.py`, without looking at any result.
- **Development signers (4)** come from PopSign's validation split, which V3.1 also used for tuning. Every constant in `lib/adapt/calibration.ts`, `dtw.ts` and `quality.ts` was chosen on them.
- **Held-out signers (6)** come from PopSign's test split. V3.1 never trained or tuned on them. They are scored once, with the constants in this commit.
- **Taught signs.** Up to 20 per signer: 14 words V3.1 knows, including 3 pairs it confuses, and up to 6 it does not. Examples come from the signer's 10 earliest recordings of a word, tests from the 3 latest. No test recording is ever learned.
- **Not taught.** Up to 40 other known words (harm to unrelated vocabulary) and every available word V3.1 does not know.
- **Systems.** General V3.1 alone, personal alone, combined, and today's panel alone and with V3.1, for 1, 3, 5 and 10 examples per sign.
- **Corrections.** Start from one example. Replay the nine other earlier recordings in order, approve a correction whenever the result is not right, then test on the same held-out recordings.
- **Primary measure.** Share of taught test recordings where the right word is suggested, combined against general alone, with 3 examples. Rates are averaged over signers, with 95 % intervals from resampling signers.
- **Safety measures.** Wrong suggestions, wrong personal suggestions on words never taught, and right general answers lost on untaught words.
- **Transfer check.** Slovo (Russian Sign Language), 4 signers, exploratory. Nothing is tuned on it.
