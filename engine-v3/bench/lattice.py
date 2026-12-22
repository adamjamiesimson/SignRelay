"""Research tool: score a grid of windows over streams, then compare online phrase-decoding rules offline.

  python lattice.py build PREFIX RUN [RUN..] --out lat.npz     (windows end every STEP frames; durations DUR frames)
The rule that wins here is implemented in lib/asl-phrase-decoder.ts and re-measured with run-streams.mjs.
"""
import argparse, json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../pipeline", f"{HERE}/../train", HERE]
from evaluate import load_model  # noqa: E402
from train import batchify  # noqa: E402
from v3model import prepare_clip, resample_to_15hz  # noqa: E402
from make_streams import signing  # noqa: E402

STEP, DUR = 4, (10, 14, 19, 25, 32, 40)


def build(prefix, runs, out, T):
    torch.set_num_threads(int(os.environ.get("THREADS", 2)))
    spec = json.load(open(prefix + ".json")); F = np.memmap(prefix + ".bin", "<f4").reshape(-1, 86, 3); ms = [load_model(r)[0] for r in runs]
    rows, clips = [], []
    for si, s in enumerate(spec["streams"]):
        X = np.array(F[s["offset"]:s["offset"] + s["n"]]); t = np.array(s["t"])
        G = resample_to_15hz(t, X, 0.0, float(t[-1])); ev = signing(G); hand = np.isfinite(G[:, :42, 0]).any(1)
        for e in range(STEP, len(G), STEP):
            if not ev[max(0, e - 7):e + 1].any(): continue
            for d in DUR:
                a = e - d
                if a < 0 or hand[a:e].sum() < 3 or not ev[a:min(a + 7, e)].any(): continue  # must begin near signing
                rows.append((si, a, e)); clips.append(G[a:e])
    print(len(rows), "windows", flush=True); P = np.zeros((len(rows), 8), np.float32); I = np.zeros((len(rows), 5), np.int16)
    order = np.argsort([len(c) for c in clips]); proto = np.load(os.path.join(os.path.dirname(runs[0]), "protos.npy")) if os.path.exists(os.path.join(os.path.dirname(runs[0]), "protos.npy")) else None
    with torch.no_grad():
        for i in range(0, len(order), 256):
            b = order[i:i + 256]; x, v, m = batchify([prepare_clip(clips[j]) for j in b]); n = int(m.sum(1).max()); x, v, m = x[:, :n], v[:, :n], m[:, :n]
            ls, es = [], []
            for mod in ms:
                e = mod.embed(x, v, m); ls.append(torch.log_softmax(mod.head(e), -1)); es.append(torch.nn.functional.normalize(e, dim=-1))
            q = torch.softmax(torch.stack(ls).mean(0) / T, -1); k = q[:, :-1].topk(5, 1); I[b] = k.indices; P[b, :5] = k.values; P[b, 5] = q[:, -1]
            if proto is not None:
                E = torch.nn.functional.normalize(torch.cat(es, -1), dim=-1).numpy(); P[b, 6] = (E * proto[I[b, 0]]).sum(1)
    np.savez(out, rows=np.array(rows), P=P, I=I)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("cmd"); ap.add_argument("prefix"); ap.add_argument("runs", nargs="+"); ap.add_argument("--out", required=True); ap.add_argument("--T", type=float, default=0.8098)
    a = ap.parse_args(); build(a.prefix, a.runs, a.out, a.T)
