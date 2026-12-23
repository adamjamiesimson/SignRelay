"""What happens to taught signs when the global model changes? V3.0 plays the old model and V3.1 the new one.   python migrate.py [compute]
Numbers: right first | right when 5 % of untaught signs also match | AUC. Everything fitted is fitted without the scored signer's group."""
import sys, time
from concurrent.futures import ThreadPoolExecutor
from spaces import *
OUT = os.environ.get("ADAPT_V30", "/home/user/data/c4/v30.npy")


def compute():
    import onnxruntime as ort
    from embeddings import run
    o = ort.SessionOptions(); o.intra_op_num_threads = 1; net = ort.InferenceSession(os.path.join(ROOT, "engine-v3/models/v3.0/model.onnx"), o)
    with ThreadPoolExecutor(3) as pool: np.save(OUT, np.concatenate(list(pool.map(lambda i: run(net, np.array(D.pts[i:i + 64], np.float32), D.len[i:i + 64]), range(0, len(E), 64)))))


def score():
    A = unit(np.load(OUT)); assert len(A) == len(E); mapped = np.zeros_like(E); T = {}
    for f in F:
        i = ~np.isin(D.signer, f); R = np.linalg.solve(A[i].T @ A[i] + 1 * np.eye(384), A[i].T @ E[i]); j = np.isin(D.signer, f); mapped[j] = unit(A[j] @ R)
        others = [s for s in D.signers if s not in f]; T[id(f)] = [low_rank(scatter(others, X)[0], .05, 32) for X in (A, E)]
    #                                              examples, recording, space for each (0: V3.0's, 1: V3.1's)
    cases = {"old model, before the change": (A, A, 0), "new model, recordings read again": (E, E, 1), "new model, old embeddings kept": (A, E, 1), "new model, old embeddings converted": (mapped, E, 1), "new model, matching space of the old one": (E, E, 0)}
    print(f"{'':42s}  25 signs, 3 examples | 100, 3 | 250, 3 | 100, 1")
    for name, (X, Q, which) in cases.items():
        out = []
        for size, k, rep in ((25, 3, 4), (100, 3, 2), (250, 3, 1), (100, 1, 2)):
            per = {}
            for s in D.signers:
                M = T[id(fold[s])][which]; x, y = unit(X @ M), unit(Q @ M); v = [detection(y[q] @ unit(x[ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, size, k, rep)]
                if v: per[s] = np.nanmean(v, 0)
            r = report(per); out.append(" ".join("%5.1f" % r[c] for c in (0, 2, 4)))
        print(f"{name:42s}", " | ".join(out), flush=True)


if __name__ == "__main__":
    t0 = time.time()
    if "compute" in sys.argv: compute()
    score(); print(round(time.time() - t0), "s")
