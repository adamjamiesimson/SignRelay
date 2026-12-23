"""What is the next recording worth, and where?   python learning.py
A. Self-test: does scoring every saved example against the vocabulary WITHOUT itself predict which signs will fail later?
B. Budget: with 100 signs and two examples each, 20 more recordings. Who should get them?
C. Corrections: can the effect of a new example on the user's other signs be known before it is saved?
D. Counterexamples: remembering "this was none of my signs"."""
from personal import *
from scipy.stats import rankdata
auc = lambda p, y: (rankdata(p)[y].sum() - y.sum() * (y.sum() + 1) / 2) / (y.sum() * (~y).sum())


class Voc:
    def __init__(self, s, names, sets):
        self.T = W0[id(fold[s])]; self.names = names; self.X = unit(D.E @ self.T) if not hasattr(Voc, s) else getattr(Voc, s); setattr(Voc, s, self.X); self.H = unit(PROTO @ self.T); self.own = np.array([CLASS.get(l, -1) for l in names]); self.sets = [list(x) for x in sets]; self.P = np.array([self.proto(c, x) for c, x in enumerate(self.sets)])
    def proto(self, c, rows):
        X = self.X[rows]; p = X.mean(0); g = self.H[self.own[c]] if self.own[c] >= 0 else 0
        if self.own[c] >= 0: p = p + np.clip((unit(p) @ g - .2) / .3, 0, 1) / len(rows) * g
        return unit(p)
    def lead(self, i, c, P=None):
        """How far recording i is ahead (or behind) with its own sign c: against the user's other signs and the general words."""
        P = self.P if P is None else P; x = self.X[i]; S = P @ x; B = self.H @ x; o = S.copy(); o[c] = -1; b = B.copy(); 
        if self.own[c] >= 0: b[self.own[c]] = -1
        return S[c] - max(o.max(), b.max()), S[c], int(o.argmax()), o.max()
    def selftest(self, c):
        """Average lead of a sign's examples, each scored without itself."""
        r = self.sets[c]
        if len(r) < 2: return self.lead(r[0], c, np.r_[self.P[:c], self.H[self.own[c]][None] if self.own[c] >= 0 else self.P[c:c + 1], self.P[c + 1:]])[0]
        v = []
        for j, i in enumerate(r): P = self.P.copy(); P[c] = self.proto(c, r[:j] + r[j + 1:]); v.append(self.lead(i, c, P)[0])
        return float(np.mean(v))


if __name__ == "__main__":
    big = [s for s in D.signers if len(D.signs(s, 3)) >= 95]; print(len(big), "signers"); rng = np.random.default_rng(0)
    A, fails = {2: [], 3: []}, {2: [], 3: []}; B = collections.defaultdict(list); C = []; TWN = collections.defaultdict(list)
    for s in big:
        for names, ex, q, t in D.draws(s, 100, 3, 3):
            tests = [q[t == c] for c in range(len(names))]
            for k in (2, 3):
                v = Voc(s, names, ex[:, :k]); st = np.array([v.selftest(c) for c in range(len(names))]); f = np.array([np.mean([v.lead(i, c)[0] < .1 for i in tests[c]]) for c in range(len(names))]); A[k].append(st); fails[k].append(f)
            v = Voc(s, names, ex[:, :2]); st = np.array([v.selftest(c) for c in range(len(names))]); agree = np.array([v.X[a] @ v.X[b] for a, b in ex[:, :2]]); near = v.P @ v.P.T - 2 * np.eye(len(v.P)); rival = near.argmax(1); measure = lambda v: (np.mean([np.mean([v.lead(i, c)[0] > .1 for i in tests[c]]) for c in range(len(names))]), np.mean([np.mean([v.lead(i, c)[0] > 0 for i in tests[c]]) for c in range(len(names))]))
            base = measure(v); weak = np.argsort(st)
            both = [];
            for c in weak: both += [x for x in (c, rival[c]) if x not in both]
            for name, order in {"nobody": [], "20 random signs": rng.permutation(len(names))[:20], "takes disagree most": np.argsort(agree)[:20], "weakest in the self-test": weak[:20], "weakest and their rivals": both[:20], "closest rival": np.argsort(-near.max(1))[:20], "everybody (100 more)": range(len(names))}.items():
                B[name].append(measure(Voc(s, names, [list(ex[c]) if c in set(order) else list(ex[c, :2]) for c in range(len(names))])))
            # C: add the third example of each sign on its own. Predicted from saved examples only; true change from later tests.
            full = {c: [v.lead(i, c)[0] for i in tests[c]] for c in range(len(names))}; loo = {c: [v.lead(i, c, None)[0] for i in v.sets[c]] for c in range(len(names))}
            for c in range(len(names)):
                P = v.P.copy(); P[c] = v.proto(c, list(ex[c])); 
                for o in np.argsort(-near[c])[:3]: C.append((np.mean([v.lead(i, o, P)[0] for i in v.sets[o]]) - np.mean(loo[o]), np.mean([v.lead(i, o, P)[0] for i in tests[o]]) - np.mean(full[o]), np.mean(full[o])))
    print("A. chance that the self-test ranks a sign that later fails below one that doesn't:", {k: round(np.mean([auc(-a, f > 0) for a, f in zip(A[k], fails[k]) if 0 < (f > 0).sum() < len(f)]), 3) for k in (2, 3)})
    for k in (2, 3): a, f = np.concatenate(A[k]), np.concatenate(fails[k]); print(f"   {k} examples: failures by self-test lead", " ".join("%s: %.0f%% (%d)" % (n, 100 * f[m].mean(), m.sum()) for n, m in (("<0", a < 0), ("0-.1", (a >= 0) & (a < .1)), (".1-.2", (a >= .1) & (a < .2)), (".2-.3", (a >= .2) & (a < .3)), (">.3", a >= .3))))
    print("B. taught signs clearly ahead / first, after spending 20 recordings"); [print("   %-28s %5.1f %5.1f" % (n, *(100 * np.mean(v, 0)))) for n, v in B.items()]
    c = np.array(C); hurt = c[:, 1] < -.03; print("C. predicted against real change for the three closest other signs: correlation %.2f; really hurt %.1f %% of the time; AUC of the prediction %.3f; of the signs predicted to lose .03 or more (%.1f %%), really lose it %.0f %%" % (np.corrcoef(c[:, 0], c[:, 1])[0, 1], 100 * hurt.mean(), auc(-c[:, 0], hurt), 100 * (c[:, 0] < -.03).mean(), 100 * hurt[c[:, 0] < -.03].mean()))
