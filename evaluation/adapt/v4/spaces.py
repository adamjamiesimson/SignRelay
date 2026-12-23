"""Linear matching spaces at growing vocabularies.   python spaces.py
First right | right when 2 / 5 / 10 % of untaught signs also match | AUC. Transforms are fitted without the scored signer's group."""
import sys, collections
import numpy as np
from common import *
D = Data(); E = D.E; F = folds(D.signers)
fold = {s: f for f in F for s in f}


def scatter(signers, X=E):
    W = []; M = []
    for s in signers:
        for l in set(D.label[D.signer == s]):
            i = np.flatnonzero((D.signer == s) & (D.label == l))
            if len(i) > 1: W.append((X[i] - X[i].mean(0)) * np.sqrt(len(i) / (len(i) - 1))); M.append(X[i].mean(0))
    W = np.concatenate(W); M = np.array(M); return W.T @ W / len(W), np.cov(M.T)


def low_rank(W, h, rank):
    w, V = np.linalg.eigh((1 - h) * W + h * np.trace(W) / len(W) * np.eye(len(W))); w, V = w[::-1], V[:, ::-1]; floor = np.exp(np.log(w[rank:]).mean()) if rank < len(w) else w[-1]
    g = 1 - np.sqrt(floor / w[:rank]); return np.eye(len(W)) - (V[:, :rank] * g) @ V[:, :rank].T


def lda(W, B, h, dim):
    w, V = np.linalg.eigh((1 - h) * W + h * np.trace(W) / len(W) * np.eye(len(W))); A = V * w ** -.5; b, U = np.linalg.eigh(A.T @ B @ A); return A @ U[:, ::-1][:, :dim] 


def lda_soft(W, B, h):
    """Every direction weighted by how much of it is sign rather than repetition (the PLDA shrinkage)."""
    w, V = np.linalg.eigh((1 - h) * W + h * np.trace(W) / len(W) * np.eye(len(W))); A = V * w ** -.5; b, U = np.linalg.eigh(A.T @ B @ A); b = np.maximum(b, 0); return (A @ U) * np.sqrt(b / (1 + b))


if __name__ == "__main__":
    S = {id(f): scatter([s for s in D.signers if s not in f]) for f in F}; print(len(D.rows), "recordings", len(D.signers), "signers")
    make = {"V3.1 embedding": lambda f: None, "3.1 personal space (rank 32)": lambda f: low_rank(S[id(f)][0], .05, 32), **{f"full whitening h={h}": (lambda f, h=h: low_rank(S[id(f)][0], h, 384)) for h in (.05, .1, .3)},
            **{f"LDA {d}, h={h}": (lambda f, d=d, h=h: lda(*S[id(f)], h, d)) for h in (.1,.3) for d in (96, 192)}, "weighted LDA h=.1": lambda f: lda_soft(*S[id(f)], .1), "weighted LDA h=.3": lambda f: lda_soft(*S[id(f)], .3)}
    for name, m in make.items():
        T = {id(f): m(f) for f in F}; out = []
        for size, k, rep in ((25, 3, 4), (100, 3, 2), (250, 3, 1), (100, 1, 2)):
            per = {}
            for s in D.signers:
                M = T[id(fold[s])]; X = E if M is None else unit(E @ M); v = [detection(X[q] @ unit(X[ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, size, k, rep)]
                if v: per[s] = np.nanmean(v, 0)
            out.append(f"{size}x{k}: " + " ".join("%5.1f" % x for x in report(per)))
        print(f"{name:30s}", " | ".join(out), flush=True)
