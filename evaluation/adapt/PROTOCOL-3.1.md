# Sprint 3.1 protocol

Committed before any fresh signer was scored. Sprint 3's protocol and results stay unchanged in `PROTOCOL.md` and `results/`.

## Cohorts

`build_cohort_31.py` picks them by a fixed hash rule. `cohort-3.1.json` lists counts and URL hashes.

| Cohort | Signers | Use |
| --- | --- | --- |
| `dev2` | 8 PopSign validation signers (4 from sprint 3, 4 new) | Every choice. V3.1 also used these signers to select its own thresholds |
| `scale` | 1 of those signers with 431 signs | Vocabulary size only |
| Historical | The 6 held-out signers of sprint 3 | Comparison only. Scored again with the final system, never used for a choice |
| `fresh` | 4 PopSign test signers no Adapt work has touched | The independent result. V3.1 never trained or tuned on them |

The global recognition sprint registered one recording per sign from all ten PopSign test signers as its own holdout. Some recordings are shared. Neither sprint tunes on them.

## Rules

1. All methods, features, thresholds and teaching rules are chosen on `dev2`, leaving out the signer being scored.
2. The commit that freezes them comes before the first scoring of `fresh`. The commit is named in the evaluation report.
3. `fresh` is scored once with: V3.1 alone, the original panel with V3.1, sprint 3 Adapt (its frozen constants) and sprint 3.1 Adapt.
4. The historical signers are scored in the same run. A better result there is not independent evidence, because we have seen how sprint 3 failed on them.
5. Nothing is changed after scoring. If a target is missed, the report says so.

## Trials

- **Main condition:** 20 taught signs (14 known to V3.1, 6 unknown), 1, 3 and 5 examples from the signer's earlier recordings, tests from the later ones.
- **Unknown signs:** every other sign V3.1 does not know, up to 8 recordings each.
- **Other known words:** tests of words the signer has not taught.
- **Vocabulary size:** 5 to 250 taught signs on `fresh` with 3 examples, up to 431 on `scale`.

## Measures and targets

Rates are averaged over signers. Intervals resample signers, and recordings of the same sign stay together.

| Measure | Target |
| --- | --- |
| Taught signs: right word suggested, 3 examples | above 70 % |
| Taught signs: wrong word suggested | below 2 % |
| Unknown signs: any word suggested | below 5 % |
| Unknown signs: a question that lacks the right answer | below 10 % |

V3.1 alone suggests a word for about 4 to 5 % of unknown signs, so the third target can only be met if Adapt also withholds some general suggestions. Any general suggestion it withholds is counted as harm to the general vocabulary.

## Added after the development work, before any fresh signer was scored

- **V3.1's own error on unknown signs is higher than we expected.** On all eight development signers it suggests a word for 15.9 % of them, not 4 to 5 %. Most are near-twins of a word it knows: Asleep and Sleep, Hungry and Wish, Stove and Oven, Short and Little, Other and Another, Bucket and Basket. The report therefore also gives unknown signs with and without these six. The target and the main measure stay as they are.
- **The policy.** Adapt must keep at least 95 % of the general words that V3.1 gets right. That limit outranks the one on unknown signs. The alternatives on development signers are in the report.
- **Vocabulary sizes** are taken from the `extra` recordings as they become available. They are scored with the same frozen commit.
