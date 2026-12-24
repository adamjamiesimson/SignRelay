# V4 and SignRelay Adapt

Read against Adapt at commit `1d5b9f4` ([PR #74](https://github.com/adamjamiesimson/SignRelay/pull/74)). This sprint changes no Adapt file.

## What Adapt stores, and what survives a model change

| Stored or shipped | Bound to V3.1? | On a move to V4 |
| --- | --- | --- |
| Example landmark clip (both hands, 13 body points, 15 Hz) | No | Kept. V4 reads the same clip |
| Example embedding, with its model id `asl-v3.1:<hash>` | Yes | Recomputed from the clip. `engine.ts` already does this when the id differs |
| Example without a clip (`legacyRows`) | Has no embedding | Unchanged: matched by landmarks, as today |
| Backup file | No: it leaves embeddings out | Restores into either version |
| Personal space (`space-data.ts`) | **Yes, but carries no id** | Must be fitted again |
| Calibration and limits (`calibration.ts`) | **Yes, but carries no id** | Must be fitted again |
| `EMBEDDING_SIZE = 384`, also used to step through the class prototypes | Yes | Must come from the model |

**The trap:** the personal space and the calibration are applied to whatever vector arrives. If only the embedder were swapped, and V4
happened to use 384 values too, nothing would fail. Results would just be wrong. Every step below exists to make that impossible.

## Is it worth it?

Probably, and L is the model to try, because it may be shipped. On eight development signers with three examples per sign, L recognised 89 % of
taught signs with 5 % of untaught ones getting through; V3.1 managed 79 % ([details](REPORT.md#teaching-new-signs-adapt)). This tested embeddings only, not Adapt.
Step 5 below decides.

## Identity

A V4 model names its embedding space in `meta.json`:

```json
"embedding": { "id": "asl-v4.0-…:<first 12 hex digits of the float model's SHA-256>", "size": 0, "metric": "cosine", "compatible_with": [] }
```

- Two vectors may be compared only when their ids are equal. `similarity()` in `engine-v4/web/runtime.mjs` throws otherwise.
- The INT8 model takes the id of the float model it was made from, as V3.1 does.
- `compatible_with` is empty: retraining always creates a new space. No mapping between two spaces is offered.

## Steps, in order

1. Give `space-data.ts` and `calibration.ts` a `FITTED_FOR` constant with the embedding id. Refuse to start when it differs from the
   embedder's id. This is worth doing even if V4 is never adopted.
2. Add a V4 embedder with the `Embedder` interface. It returns the id, size, class words and prototypes from `meta.json`.
3. Take the vector size from the embedder instead of the constant.
4. Refit with Adapt's own scripts, `fit_space.py` then `fit_decision.py`, on its development signers and V4 embeddings.
5. Score Adapt again on signers used by neither project. The published 3.1 results do not carry over.
6. Ship model, space and calibration together. On first start Adapt recomputes every stored example that has a clip.

**Going back** is the same operation in the other direction. Clips are never changed, so nothing is lost.

## Cost for the user

Recomputing takes one model run per stored example. Until it finishes, signs without a new vector must not be matched by
embedding; landmark matching still works. Examples that cannot be recomputed must be shown to the user as "please record again", not
dropped silently. `reembed()` in `engine-v4/web/runtime.mjs` returns them as `lost`.

One improvement needs new recordings: V3.1's tracker drops a second hand that MediaPipe gives the same label as the first, so old
clips of two-handed signs can miss it. V4 works on such clips, but re-teaching a two-handed sign may improve it.
