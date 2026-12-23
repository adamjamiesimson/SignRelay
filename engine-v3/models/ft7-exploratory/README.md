# ft7: exploratory fine-tune of V3.1 (not used by the app)

V3.1 fine-tuned on 7,120 further PopSign v2.1 training clips with spliced neighbours, sign-boundary negatives, a synthetic second
hand and distillation from V3.1. It tied V3.1 on validation, so the sprint 02 protocol excluded it from adoption. On holdout-3 it made
fewer wrong accepts (0.7 % instead of 2.0 % of PopSign clips) but also fewer correct ones (51.3 % instead of 54.1 %). That is a reason to
test it on **new** data, not a result to adopt it from. Details: [sprint report](../../../docs/sprint-02-recognition/REPORT.md).

Training data: PopSign ASL v2.1 (Starner et al., Georgia Tech and DPAN) and FSBoard (Google), both CC BY 4.0.
