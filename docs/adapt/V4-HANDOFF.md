# What a new global model must bring for personal signs

For the team building V4. Checked against `sprint/signrelay-v4` at commit `ceaa419` on 23 December 2026.

> **Update, sprint 11:** V4 L now has a provider and fitted numbers, and was compared with V3.1 inside Adapt. See the [Adapt 5 report](../sprint-11/ADAPT5_REPORT.md) and
> [integration handoff](../sprint-11/INTEGRATION_HANDOFF.md). This page still describes what any later model needs. The list of models is now `lib/adapt/configurations.ts`,
> and `evaluation/adapt/v5/fit5.py` does all the fitting steps of section 3 in one run.

**In short:** taught signs survive a new model, because Adapt keeps the recordings and reads them again. V4 needs to supply an adapter of about 30 lines and a set of fitted numbers. Without the numbers it is not used for personal signs, and V3.1 carries on.

## 1. The interface

`EmbeddingProvider` in `lib/adapt/provider.ts`:

| Field | V4 source | Notes |
| --- | --- | --- |
| `model` | `embeddingId` | Must change whenever the weights or the input step change |
| `name` | "ASL V4" | Shown to people |
| `size` | `embeddingSize` | Any size works |
| `vocabulary` | `"asl"` | Language of `labels` |
| `labels`, `prototypes` | `classes`, `prototypes` | Prototypes in the same space as the embeddings |
| `embed(clip)` | `recognize(frames)` | Embedding plus the general answer, see below. `null` when there is too little to go on |
| `tuning` | Fitted by step 3 | Not optional |
| `close()` | `release()` | |

```ts
// lib/adapt/asl-v4-embedder.ts, not written yet because there is no frozen V4 model
embed: async clip => {
  const out = await v4.recognize(clip);
  return out && { embedding: out.embedding, general: {
    accepted: out.accepted, top: out.decision.top5, pUnknown: out.decision.scores.p_unknown, proto: out.decision.scores.proto_cos ?? 0 } };
}
```

Give it a name in `lib/adapt/configurations.ts`, with its source first, and keep V3.1 behind it for as long as V3.1's files are shipped. Nothing else in Adapt names a model. The session takes one `embed` call at a time, so an ONNX session needs a queue, as in `asl-v31-embedder.ts`.

## 2. What the input may rely on

A stored recording has at most 48 frames at 15 Hz with 55 points: two hands and the 13 upper-body points V3.1 and V4 share. It is cut to two frames before and after the hands, like V4's own input. **It has no face mesh, no video, and hands in the slots the tracker gave them.**

- **Compute what you need from these 55 points.** Finger articulation, palm direction and the relation between the hands can all be derived from them, and V4 does that inside the graph. A model that needs a face mesh or image crops can't read any sign taught before it.
- **A second hand can be missing in old recordings.** When the tracker gives both hands the same left or right label, V3.1's input step drops one. V4's `gatherFrame4` keeps it. Old recordings of two-handed signs may therefore show one hand. We could not measure how often: our extracted data has already lost the second hand.
- **To fix that for new recordings,** the tracker should deliver frames made by `gatherFrame4`. The stored format has room. Check first that V3.1's answers don't change.
- **Long signs** are thinned to 48 frames before V4 assigns the hands, where V4 does it after. Please test V4 on thinned clips.

## 3. The numbers to fit

The limits belong to one exact model. We measured what happens without them (V3.0 as the old model, V3.1 as the new one, 18 development signers, 3 examples, nothing fitted on the signer being scored):

| 100 taught signs | Right sign first | Right, when 5 % of untaught signs also match |
| --- | --- | --- |
| Old model, before the change | 94.0 % | 66.1 % |
| New model, recordings read again | **94.5 %** | **70.5 %** |
| New model with the old model's matching space | 94.6 % | 66.6 % |
| Old embeddings converted to the new space | 93.2 % | 53.8 % |
| Old embeddings kept as they were | 39.4 % | 13.4 % |

(`evaluation/adapt/v4/migrate.py`)

To fit V4, run the V4 network over the development recordings and put `rows.json`, `emb.npy`, `logit.npy` and `len.npy` in one folder, in the format `cache.py` writes. Then:

```bash
export ADAPT_MODEL=/path/to/v4 ADAPT_CACHE=/path/to/cache   # ADAPT_MODEL holds meta.json and policy-strict.json
python evaluation/adapt/v4/space_file.py lib/adapt/space-data-v4.ts
cp lib/adapt/tuning-v31.ts lib/adapt/tuning-v4.ts           # then point it at space-data-v4 and change its version
python evaluation/adapt/v4/trials.py trials.npz 1 0
python evaluation/adapt/v4/fit.py trials.npz --write lib/adapt/tuning-v4.ts       # numbers for other languages
export ADAPT_TRIALS=/path/to/trials
for k in 1 2 3 5; do for h in 0 .5 .9; do python evaluation/adapt/v4/trials.py $ADAPT_TRIALS/tH$k-$h.npz 1 0 $k $h; done; done
python evaluation/adapt/v4/limits42.py 3                    # shows the limits; put them in fit42.py
python evaluation/adapt/v4/fit42.py lib/adapt/tuning-v4.ts  # the decision, run last
```

- **`rows.json` must mark the signs V4 was trained to reject** with `"oov_group": "train_as_unknown"`. They are left out of the fit. Otherwise the decision learns to trust a warning that new signs never get.
- **The `.5` and `.9` runs hide taught words from the model's vocabulary.** On the development signers it knows 93 % of what is taught. Real personal signs are mostly new to it.

`fit42.py` writes the decision and the limits. The advice limits (`advice`, when to ask for another take) and `general` are similarities or chances that belong to the model too, and need checking by hand.

`providerProblem` refuses a provider whose tuning names another model, has another size, or is missing. Such a build falls back to V3.1 instead of giving odd matches.

## 4. What happens to people's signs

1. The recordings are the source of truth. An embedding is only a cache with the model's id on it.
2. V4 reads the saved recordings 8 at a time, while V3.1 keeps matching. People can go on signing, and see that their signs are being updated.
3. Embeddings are saved every 256 recordings or 1.5 seconds. If the page closes, it continues next time.
4. Adapt switches once V4 has read everything it can. V3.1 is then unloaded.
5. The previous embedding is kept beside the new one. Going back to the older model needs no reading at all.
6. A recording V4 can't read stays, and is matched by landmarks.
7. Signs from the original panel have no recording in this format. They are matched by landmarks with any model, as today.

Tested with both real networks in the shipped code (`evaluation/adapt/migration.ts`) on one development signer: all 119 readable recordings ended up with exactly the embedding they would have had if taught fresh. It took about 20 ms per recording on a server. During the move the old model put the right sign first in 58 of 60 tests, the same as before it, and the new one in 60 afterwards.

**While two models are loaded, memory use is higher.** That is only while signs are moving, but test it on a phone.

## 5. Before V4 is tested with Adapt

- **Adapt's test B can't be used for V4 as things stand.** V4's PopSign training plan contains 2,052 of its recordings, and track R contains recordings or people of test A. The [dataset sprint](https://github.com/adamjamiesimson/SignRelay/pull/77) has a command that removes them. If V4 has already trained on them, a new cohort is needed.
- **Track R weights can't be shipped,** so don't fit the shipped tuning on a track R model.
- `engine-v4/bench/fewshot.py` compares embeddings with a plain class average. Adapt adds the matching space, the general word and the joint decision. Use `trials.py` and `fit.py` for a number that predicts what people get.

## 6. What would help personal signs most

From the errors of Adapt 4 (see [EVALUATION-4.md](EVALUATION-4.md)):

1. **A sense of "unknown" that works for signs the model never met.** V3.1 was trained to reject 10 particular signs. It says "unknown" with more than 0.5 to 75 % of their recordings, and to **none** of the recordings of 20 signs it never met. In use, its "unknown" score therefore says almost nothing. Even with nothing taught, V3.1 suggests a wrong word for 11 to 14 % of signs it never met (development signers). Adapt can only hold such words back at the cost of right ones. **Please measure V4 on unknown signs that appear nowhere in its training,** not on the ones it learned to reject. Our own first fit made that mistake.
2. **An embedding that separates signs it was not trained on.** This limits large vocabularies more than any matching rule we tried.
3. **Different embeddings for signs that differ in one detail.** 16 pairs, such as COUCH and PORCH or BIG and TALL, look the same to V3.1 however many examples there are (`evaluation/adapt/v4/twins.json`). Some of them may be the same movement in the recordings. A fluent signer should check.

The INT8 weights of V3.1 from [PR #75](https://github.com/adamjamiesimson/SignRelay/pull/75) can be used today. Their embeddings match the float ones to a cosine of 0.9996 (median), and signs taught with one are recognised as well with the other: 93.9 % against 94.1 % right first (6 signers, 100 signs, `v4/int8.py`). They still need their own model id.
