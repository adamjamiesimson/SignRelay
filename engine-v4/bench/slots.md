# Which slot a hand goes into

A fault found during pilots. The first V4 rule trusted a single visible pose wrist and always put two tracks into two slots. In
one-handed clips it filed hands on the wrong side: 88 of 2,339 PopSign development clips were fully swapped, and unchanged V3.1
networks read those at 15 % instead of 80 %. All pilots before this fix (names `p1-*`, `a-*`) were trained with the fault.

Judged on 2,200 PopSign and 2,200 ASL Citizen **training** clips. "Usual side" is the share of one-handed clips on the side the signer
normally uses; it does not depend on any model.

| Rule | PopSign: V3.1 right | usual side | ASL Citizen: V3.1 right | usual side |
| --- | --- | --- | --- | --- |
| MediaPipe labels, unchanged | 90.1 % | 92.0 % | 58.3 % | 89.9 % |
| First V4 rule | 86.5 % | 88.9 % | 57.7 % | 88.7 % |
| Label votes in full, no guess from a far wrist | 88.4 % | 91.5 % | 58.3 % | 90.3 % |
| Label only | 88.3 % | 91.3 % | 58.3 % | 89.6 % |
| Label only, one slot for one hand | 89.5 % | 93.8 % | 58.1 % | 92.3 % |
| **Label and clear wrist, one slot for one hand** (used, contract `clip4-2`) | 89.8 % | 94.1 % | 58.1 % | 93.1 % |

V3.1 was trained on unchanged labels, so its accuracy favours the first row slightly.
