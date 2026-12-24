# Adapt 5: evaluation plan

Written on 2026-12-24, before any space, calibration or rule was fitted for V4 L. One comparison had been run: both models on the
development signers with 3.1's matching space refitted for each. V4 L was level with V3.1 there (`compare.py`).

## Who has met whom

Counts from the leakage ledger of the dataset sprint (`evaluation/adapt/v5/audit.py`, full output in `evaluation/adapt/results/v5/exposure.json`).

| Set | People / recordings | V3.1 trained on | V4 L trained on | V4 R trained on | Seen by earlier evaluations |
| --- | --- | --- | --- | --- | --- |
| Development (PopSign) | 18 / 23,678 | nobody | nobody | nobody | Yes, all of it. 8 people also chose the V4 models, 10 were in V4's final test |
| Test A (ASL Citizen) | 8 / 5,448 | nobody | nobody | 4 people, 2,317 recordings | Scored for Adapt 4.0 and studied for 4.2 |
| Test B (PopSign) | 8 / 15,039 | **8 people**, 0 recordings | **8 people, 3,217 recordings** | same as V4 L | Scored for 4.2 |
| Test C (ASL Citizen) | 14 / 8,400 | nobody | nobody | 4 people, 1,825 recordings | Scored once for 4.2. 3 people (437 recordings) also helped choose V4 |
| LSFB development | 13 / 6,459 | nobody | nobody | nobody | No |
| **LSFB test** | 14 / 7,097 | nobody | nobody | nobody | **No** |
| **MINDS test** | 12 / 1,158 | nobody | nobody | nobody | **No**. Reserved for this purpose in PR #77 |

- **Test B is not used for V4 L.** The V4 handoff counted 2,052 shared recordings; with the Sprint 02 clips V4 L was also trained on, it is 3,217.
- **V4 R is not used** at all: it may not ship, and tests A and C contain its training signers.
- LSFB-ISOL is French Belgian Sign Language cut out of conversations (CC BY-NC-SA, evaluation only, nothing redistributed). MINDS-Libras is Brazilian
  Sign Language recorded in a studio (CC BY 4.0). Both test teaching signs that no network knows. They say nothing about general ASL words, because
  Adapt ignores the general vocabulary outside ASL.
- No unseen ASL signers with enough repeats remain. ASL results on tests A and C are therefore a **second look**: independent of both
  models' training, but not of the history of Adapt.

## What each set is for

| Purpose | Data |
| --- | --- |
| Fitting spaces, calibration and limits; choosing between ideas | Development, always scored on signers left out of the fit. LSFB development for ideas that must hold outside ASL |
| Confirming the frozen result, ASL | Tests A and C together (22 people), once |
| Confirming the frozen result, unseen signs | MINDS and LSFB test, once |

LSFB people were ranked by number of signs and dealt alternately into the two halves before extraction. Tests are embedded and scored
only after the commit that freezes the code. Whatever they show is reported, and nothing is changed afterwards.

## Systems

A: V3.1 with Adapt 3.1's rules. B: V3.1 with 4.2's rules. C: V4 L with 3.1's rules, refitted. D: V4 L with 4.2's rules, refitted.
E: V4 L with a new policy. F: V3.1 for general words, V4 L for personal matching. If the new policy also runs on V3.1, that is reported as A+,
so that a better policy is not mistaken for a better model.

## Measures

1. **Taught signs suggested correctly at the same rate of wrong suggestions on unknown signs** (5, 7 and 10 %). This separates recognition from caution.
2. The same at the same share of taught signs answered, and wrong suggestions at the same share answered correctly.
3. Everything at each system's own limits: right, offered in a question, wrong, nothing; unknown signs wrong and asked about.
4. By vocabulary size, number of examples, similar signs, signer, session.

Every signer counts the same. Intervals resample signers and signs. Unknown signs that the general network was trained to reject are
excluded or reported separately, because rejecting them says nothing about new ones.

## When the default would change

A new system replaces 3.1 only if, on the confirming ASL data, it suggests at least 5 points more taught signs correctly at equal wrong suggestions
(lower end of the interval above 0) and is not worse on the unseen signs. Otherwise the recommendation is to keep V3.1 with 3.1's rules, whatever the development data say.

## Freeze for ASL (added 2026-12-24, before tests A and C were read by V4 L or scored)

- **Candidate:** F, as in this commit. G shows how much of a difference is the policy and not the model. A, B, C, D and E are reported too.
- **Tests A and C allow one example only.** Hardly anyone in them recorded a sign three times or more. Three examples can only be confirmed on MINDS and LSFB.
- **Main comparison:** F against A at **25 signs, 1 example**, both tests together. Taught signs right when untaught known words right and never-met signs wrong are
  both the same as with A (`score5.py`, "at A's rates"). A comparison that moves a single limit was dropped: on development data it bought taught signs with general words.
  Sizes 5, 10, 50, 100 and 250 are reported beside it.
- **One question added from LSFB development data (partial, 10 people):** V4 L put the right sign first more often for signs made with two hands (68 % against 56 %), and
  not for signs made with one (56 % against 58 %). PopSign, the ASL development data, was signed with one hand, so nothing there could show it. Tests A and C are
  also reported separately for signs with both hands visible in more than half, and in less than a fifth, of the frames with hands.
- **Still open, and only outside ASL:** separate limits for languages without general words, and what to do about a lost second hand. Both are settled on LSFB
  development data and frozen by another commit before MINDS and the LSFB test are scored.

## Freeze outside ASL (added 2026-12-24, before MINDS or the LSFB test were embedded or scored)

- **Settled on LSFB development (13 people):** outside ASL, Adapt 5 suggests from .80 and asks from .50. Never-met signs then get a wrong word in 6 to 8 % of cases,
  and not in 21 %. No landmark stage after V4 L (+1.1 points [−0.3, +2.7] on look-alikes). The lost second hand stays as it is in stored recordings, and is only
  reported to the user, from 30 % of the frames.
- **Main comparison:** F against A at **10 signs, 3 examples**, separately for MINDS and the LSFB test. Taught signs right when as many never-met signs get a wrong word
  as with A. There are no general words outside ASL, so only the limit for taught signs moves. Other sizes and 1 example are reported beside it.
- **"Not worse"** in the rule above means: the difference is not below 0 with its whole interval, on either set.
