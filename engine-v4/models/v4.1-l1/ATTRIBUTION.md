# SignRelay V4.1 candidate `v4.1-l1`: attribution

A candidate, **not used by the app**. [Model card](../../../docs/sprint-10/MODEL-CARD-L.md). Trained by SignRelay from MediaPipe landmarks derived from:

- **PopSign ASL v2.1**, Starner et al., Georgia Tech and the Deaf Professional Arts Network.
  [Dataset](https://signdata.cc.gatech.edu/data/popsign_v2_1/game/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **FSBoard**, Google: fingerspelling as "unknown" examples.
  [Dataset](https://huggingface.co/datasets/google/fsboard) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **SWL-LSE**, Spanish Sign Language: shapes of the second hand, and a side task that was removed from the model. No Spanish sign is an ASL label.
  [Dataset](https://zenodo.org/records/13691887) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Studio Galt** ASL motion capture: shapes of the base hand. CC0, named with thanks.

Changes: landmarks were extracted, rescaled, mirrored, cut and augmented.
One member is SignRelay V3.1 unchanged ([its attribution](../../../public/models/asl-v31/ATTRIBUTION.md)); V3.1 was also a teacher.
ASL Citizen was used for evaluation and for comparing designs, not for training. No recordings, signer data or landmarks are included.
