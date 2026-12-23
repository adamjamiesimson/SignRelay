"""Can personal signs use the INT8 weights of the same network (PR #75)?   python int8.py MODEL.onnx
Teach and test with either weights. Numbers: right first | right when 5 % of untaught signs also match | AUC, at 100 signs, 3 examples."""
import sys, time
from concurrent.futures import ThreadPoolExecutor
import onnxruntime as ort
from embeddings import run
from spaces import *

if __name__ == "__main__":
    t0 = time.time(); keep = [s for s in D.signers][::3]; m = np.flatnonzero(np.isin(D.signer, keep)); o = ort.SessionOptions(); o.intra_op_num_threads = 1; net = ort.InferenceSession(sys.argv[1], o)
    with ThreadPoolExecutor(3) as pool: B = np.concatenate(list(pool.map(lambda i: run(net, np.array(D.pts[m[i:i + 32]], np.float32), D.len[m[i:i + 32]]), range(0, len(m), 32))))
    B = unit(B); c = (B * E[m]).sum(1); print(len(m), "recordings of", len(keep), "signers; same recording, float against INT8: cosine median %.4f, lowest 1 %% %.4f" % (np.median(c), np.quantile(c, .01)))
    I = np.zeros_like(E); I[m] = B
    for name, X, Q in (("float", E, E), ("INT8", I, I), ("taught with float, signed with INT8", E, I)):
        per = {}
        for s in keep:
            f = fold[s]; M = low_rank(scatter([q for q in D.signers if q not in f])[0], .05, 32); x, y = unit(X @ M), unit(Q @ M); v = [detection(y[q] @ unit(x[ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, 100, 3, 3)]
            if v: per[s] = np.nanmean(v, 0)
        r = report(per); print(f"{name:38s}", " ".join("%5.1f" % r[c] for c in (0, 2, 4)), flush=True)
    print(round(time.time() - t0), "s")
