"""Two of the user's signs keep being mixed up. What settles it?   python confused.py
For each signer and each pair of their signs that stand close together, three recordings are saved for each. "Observed" confusions come from two
further recordings per sign (what the user would have corrected); the remedy uses only recordings the user would have made by then, and the
result is measured on recordings used for neither. Words that are one sign (twins.json) are reported apart."""
from personal import *


def run(s, a, b, rng, X, H, reps=6):
    A, B = (np.flatnonzero((D.signer == s) & (D.label == l)) for l in (a, b)); out = []
    if min(len(A), len(B)) < 9: return out
    for _ in range(reps):
        A, B = rng.permutation(A), rng.permutation(B); P = lambda r, l: unit(X[r].mean(0) + (H[CLASS[l]] / len(r) if l in CLASS else 0)); judge = lambda ra, rb, t, y: (X[t] @ P(ra, a) - X[t] @ P(rb, b)) * y
        seen = [(i, 1) for i in A[3:5]] + [(i, -1) for i in B[3:5]]; miss = [(i, y) for i, y in seen if judge(A[:3], B[:3], [i], y)[0] < .05]
        if not miss: continue
        ta, tb = A[6:12], B[6:12]; hard, y = miss[0]; na, nb = A[5:6], B[5:6]; acc = lambda ra, rb: np.r_[judge(ra, rb, ta, 1) > 0, judge(ra, rb, tb, -1) > 0].mean(); a3, b3 = A[:3], B[:3]
        own, oth = (lambda n: (np.r_[a3, n], b3) if y > 0 else (a3, np.r_[b3, n])), (lambda n: (np.r_[a3], np.r_[b3, n]) if y > 0 else (np.r_[a3, n], b3))
        d = unit(X[a3].mean(0) - X[b3].mean(0)); # one direction for this pair, from everything recorded so far
        out.append(dict(nothing=acc(a3, b3), missed=acc(*own([hard])), new_own=acc(*own(na if y > 0 else nb)), new_other=acc(*oth(nb if y > 0 else na)), both_new=acc(np.r_[a3, na], np.r_[b3, nb]), missed_and_other=acc(*((np.r_[a3, hard], np.r_[b3, nb]) if y > 0 else (np.r_[a3, na], np.r_[b3, hard]))), two_each=acc(np.r_[a3, A[4:6]], np.r_[b3, B[4:6]]), misses=len(miss)))
    return out


if __name__ == "__main__":
    rng = np.random.default_rng(0); R = {"twins": collections.defaultdict(list), ".45-.6": collections.defaultdict(list), ".6-.75": collections.defaultdict(list), ">.75": collections.defaultdict(list)}
    for s in D.signers:
        T = W0[id(fold[s])]; X, H = unit(D.E @ T), unit(PROTO @ T); names = [l for l, r in ((l, np.sum((D.signer == s) & (D.label == l))) for l in sorted(set(D.label[D.signer == s]))) if r >= 9]
        if len(names) < 2: continue
        C = unit(np.array([X[(D.signer == s) & (D.label == l)].mean(0) for l in names])); N = C @ C.T
        for i, j in zip(*np.nonzero(np.triu(N > .45, 1))):
            v = run(s, names[i], names[j], rng, X, H); g = "twins" if frozenset((names[i], names[j])) in TW else ".45-.6" if N[i, j] < .6 else ".6-.75" if N[i, j] < .75 else ">.75"
            if v: R[g][s, names[i], names[j]] = {k: np.mean([x[k] for x in v]) for k in v[0]}
    for g, v in R.items():
        if v: K = list(next(iter(v.values()))); print(f"{g}: {len(v)} pairs, {len({k[0] for k in v})} people | " + " ".join(f"{k} {100 * np.mean([x[k] for x in v.values()]) if k != 'misses' else np.mean([x[k] for x in v.values()]):.1f}" for k in K), flush=True)
