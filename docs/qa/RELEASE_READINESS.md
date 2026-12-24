# Release readiness

> **Superseded on 24 December 2026.** This is the state at the end of sprint 08. The current assessment, defect matrix and device instructions are in the [sprint 09 handoff](../sprint-09/RELEASE_HANDOFF.md).

**Verdict: not ready for production.** Assessed on 23 December 2026.

| Version | Verdict | Why |
| --- | --- | --- |
| `main`, live now | Has known P0 defects | By reading the code: a reload loses the transcript, removed words can still be spoken, and some languages speak words nobody confirmed |
| PR #76 alone | Not ready | Two P0 defects (QA-001, QA-002) and two P1 defects (QA-006, QA-007) |
| PR #76 with this branch | **Ready for supervised sessions, with the limitations below** | No open P0 or P1 defect. No real signer or device has used it |

[Defect register](DEFECT_REGISTER.md) · [Audit](INDEPENDENT_AUDIT.md) · [Performance](PERFORMANCE_BASELINE.md)

## Before production

| # | Criterion | State |
| --- | --- | --- |
| 1 | No open P0 or P1 defect | Met with this branch |
| 2 | The whole suite passes on the commit to be released | Met here. Repeat on the release commit |
| 3 | Fluent signers use every offered language in a supervised session, and wrong and missed signs are counted | **Not met. Blocks release** |
| 4 | iPhone with Safari, Android with Chrome and a Mac with Safari: start, sign, add, speak, lock, return | **Not met. Blocks release** |
| 5 | The Dell Latitude 3510 runs for 30 minutes at 10 or more frames per second | **Not met. Blocks release** |
| 6 | A screen reader user and a keyboard-only user finish a conversation | **Not met. Blocks release** |
| 7 | Speech is heard through real speakers in each offered language, or its absence is explained | Not met |
| 8 | The owner accepts or changes the open P2 defects | Owner's decision |
| 9 | The privacy policy names a responsible person and a contact, which it still marks as "Owner to confirm" | Owner's decision |
| 10 | The previous version can be restored, and somebody has tried it | Described in the integration report. Not tried |

## Limitations to tell testers

- A return visit needs a connection. A conversation already running survives losing it.
- The first visit downloads about 70 MB and takes about 50 seconds at 10 Mbit/s.
- With several cameras, the browser decides which one is used.
- Switching to another tab discards words that were not yet added.
- Unsaved words stay in the browser until they are cleared. On a shared computer, use Clear local data.
- Recognition is a research preview. Check every word before adding it.

## Session for real devices

About 20 minutes for each device, plus 30 for step 8.

1. First visit on mobile data. Note the time until "Ready".
2. Refuse the camera, then allow it.
3. Add five words. Remove the second while the first is spoken. Only the others should be heard.
4. Reload. The words should still be there.
5. Lock the device for two minutes, return and start the camera again.
6. Rotate it. Switch between front and rear camera if the browser offers it.
7. Start and pause the camera 20 times (QA-027).
8. On the Dell, add `?perf` to the address and leave it running for 30 minutes.

## Decisions for the owner

1. **Merge order.** This branch builds on #76, so merge it into #76 first, then decide about `main`.
2. **Shared computers.** Keeping unsaved words (QA-001) prevents losing them but leaves them visible to the next user. Recommendation: accept it, because Clear local data removes them and the policy says so.
3. **Offline use.** If it is needed at events, a service worker (QA-011) comes before anything else open.
