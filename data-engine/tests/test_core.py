"""Unit tests on made-up data. Need numpy only: no MediaPipe, no network, no dataset."""
import contextlib, functools, http.server, io, json, math, os, tempfile, threading, unittest, zipfile
from unittest import mock

import numpy as np

from signdata import REPO, extract as X, fetch, hands as H, manifest, mocap, plans, protect, quality as Q, swl, v31, vocab


def hand(cx, cy, size=.05):
    """21 points: wrist at the bottom, fingers fanned out above it."""
    p = np.zeros((21, 3), np.float32); p[0] = cx, cy, 0
    for f in range(5):
        for k in range(4): p[1 + 4 * f + k] = cx + (f - 2) * size * .35, cy - size * (.6 + .3 * k), 0
    return p


def clip(T=24, left=(.65, .6), right=(.35, .6), move=0.):
    """Both hands in true order (0 = left). Returns obs, label, score, pose, ts."""
    obs, pose = np.full((T, 2, 21, 3), np.nan, np.float32), np.full((T, 33, 4), np.nan, np.float32); lab, score = np.full((T, 2), -1, np.int8), np.zeros((T, 2), np.float32)
    for t in range(T):
        dy = move * math.sin(t / 3)
        for s, c in enumerate((left, right)):
            if c is None: continue
            obs[t, s] = hand(c[0], c[1] + dy); lab[t, s] = s; score[t, s] = .95
        pose[t, 11], pose[t, 12] = (.6, .4, 0, .99), (.4, .4, 0, .99)
        for s, c in enumerate((left, right)): pose[t, 15 + s] = (*(c or (0, 0)), 0, .99 if c else 0.); pose[t, 15 + s, 1] += dy if c else 0
    return obs, lab, score, pose, np.arange(T) * 67


class Identity(unittest.TestCase):
    def test_detection_order_does_not_matter(self):
        o, l, s, p, ts = clip(move=.05); odd = np.arange(len(o)) % 2 == 1; o[odd] = o[odd][:, ::-1]; l[odd] = l[odd][:, ::-1]
        who = H.identify(o, l, s, p, ts); g = H.gather(o, who["index"])
        self.assertTrue((g[:, 0, 0, 0] > .5).all() and (g[:, 1, 0, 0] < .5).all()); self.assertEqual(who["basis"], ["pose", "pose"])

    def test_wrong_label_does_not_rename_a_hand(self):
        o, l, s, p, ts = clip(left=None); l[5:15, 1] = 0; who = H.identify(o, l, s, p, ts)
        self.assertTrue((who["index"][:, 0] == -1).all() and (who["index"][:, 1] == 1).all()); self.assertAlmostEqual(who["agreement"][1], 14 / 24, places=3); self.assertIsNone(who["agreement"][0])

    def test_two_hands_with_one_label_both_survive(self):
        o, l, s, p, ts = clip(); l[:] = 1; self.assertTrue((H.identify(o, l, s, p, ts)["index"] >= 0).all())

    def test_one_hand_reported_twice_counts_once(self):
        o, l, s, p, ts = clip(); o[8:12, 0] = o[8:12, 1] + .002; s[8:12, 0] = .6; who = H.identify(o, l, s, p, ts)
        self.assertEqual(who["doubles"], 4); self.assertTrue((who["index"][8:12, 0] == -1).all() and (who["index"][8:12, 1] == 1).all())

    def test_clasped_hands_are_not_doubles(self):
        o, l, s, p, ts = clip(left=(.505, .6), right=(.495, .6)); self.assertEqual(H.identify(o, l, s, p, ts)["doubles"], 0)

    def test_no_hands(self):
        o, l, s, p, ts = clip(left=None, right=None); who = H.identify(o, l, s, p, ts); self.assertTrue((who["index"] == -1).all()); self.assertEqual(who["basis"], ["none", "none"])

    def test_stationary_hand_is_present_with_zero_speed(self):
        o, l, s, p, ts = clip(); o[:, 1, :, 0] += np.linspace(0, .2, len(o))[:, None]; p[:, 16, 0] += np.linspace(0, .2, len(o)); g = H.gather(o, H.identify(o, l, s, p, ts)["index"]); sp = H.relations(g, p, ts)["wrist_speed"]
        self.assertTrue(np.isfinite(g[:, 0]).all()); self.assertLess(np.nanmax(sp[:, 0]), .01); self.assertGreater(np.nanmax(sp[:, 1]), .1); self.assertEqual(H.two_hand_stats(g)["hand_count"], 2)


class Extraction(unittest.TestCase):
    def pack(self, w=480, h=360, **k):
        o, l, s, p, ts = clip(**k); return X.finish(X.pack(o, o * 0, l, s, p, p[..., :3] * 0, ts), w, h)

    def test_round_trip(self):
        res, info = self.pack()
        with tempfile.TemporaryDirectory() as d: X.save(os.path.join(d, "a", "b.npz"), 480, 360, res); q = X.load(os.path.join(d, "a", "b.npz"))
        self.assertEqual(q["hands"].shape, (24, 2, 21, 3)); self.assertAlmostEqual(float(q["hands"][0, 0, 0, 1]), .6 * 360 / 480, places=3); self.assertEqual(info["hand_count"], 2)

    def test_v31_reads_the_file(self):
        x, v, f = v31.prepare(v31.points({**self.pack()[0], "width": 480, "height": 360})); self.assertEqual((x.shape, int(f.sum())), ((48, 86, 3), 24)); self.assertTrue(v[:24, :42].all() and not v[:, 55:].any())

    def test_size_and_aspect(self):
        self.assertEqual(X.out_size(1080, 1920), (270, 480)); self.assertEqual(X.out_size(640, 480), (480, 360)); np.testing.assert_allclose(X.aspect([[1., 1., .5]], 270, 480), [[.5625, 1, .5]])


class Quality(unittest.TestCase):
    def rec(self, key, signer="a", sign="x", sha=None, **k):
        o, l, s, p, ts = clip(**k); res, info = X.finish(X.pack(o, o * 0, l, s, p, p[..., :3] * 0, ts), 480, 480)
        return {"key": key, "status": "ok", "signer": signer, "sign": sign, "sha256": sha or key, "width": 480, "height": 480, "fps": 30, **info}, {"hands": H.gather(o, res["left_right"]), "pose": p, "ts_ms": ts}

    def run_audit(self, *items): s = {r["key"]: q for r, q in items}; return Q.audit([r for r, _ in items], lambda r: s[r["key"]])

    def test_duplicates(self):
        f, pairs = self.run_audit(self.rec("1", move=.05), self.rec("2", move=.05), self.rec("3", signer="b", move=.05), self.rec("4", sign="y", move=.05), self.rec("5", move=.3), self.rec("6", sha="5", move=.3))
        self.assertIn("duplicate_motion", f["2"]); self.assertNotIn("duplicate_motion", f["1"]); self.assertIn("near_identical_people", f["3"]); self.assertIn("label_conflict", f["4"]); self.assertIn("duplicate_file", f["6"]); self.assertNotIn("duplicate_motion", f["5"]); self.assertTrue(pairs)

    def test_flags(self):
        r, q = self.rec("1", left=None, right=None); self.assertEqual(Q.flags(r, q), ["no_hands"]); self.assertEqual(Q.flags({"status": "error"}), ["decode_error"])
        r, q = self.rec("2", move=.3); self.assertIn("ends_moving", Q.flags(r, q)); r, q = self.rec("3"); self.assertEqual(Q.flags(r, q), [])


def row(**k):
    return manifest.row(**{**dict(dataset_id="d", recording_id="r1", signer_id="d:1", kind="video", sign_language="ase", mapping_status="none", licence_id="cc-by-4.0", licence_track="L", provenance={"file": "x"}, training_eligible=False,
                                  training_reason="x", evaluation_eligible=False, evaluation_reason="x", split="excluded"), **k})


class Manifest(unittest.TestCase):
    def test_valid_and_deterministic(self):
        rows = [row(), row(recording_id="r2", duration_s=2)]; self.assertEqual(manifest.validate(rows), [])
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, "a.jsonl.gz"), os.path.join(d, "b.jsonl.gz"); self.assertEqual(manifest.write(a, rows), manifest.write(b, rows)); self.assertEqual(open(a, "rb").read(), open(b, "rb").read()); self.assertEqual(manifest.read(a), rows)

    def test_problems(self):
        for bad in (dict(signer_id="1"), dict(split="train"), dict(training_eligible=True), dict(label_normalised="DOG"), dict(fps="30"), dict(provenance=None), dict(synthetic=1)): self.assertTrue(manifest.validate([row(**bad)]), bad)
        self.assertTrue(manifest.validate([row(), row()])); self.assertRaises(ValueError, manifest.row, nonsense=1)


class Protection(unittest.TestCase):
    use = {"t1": {"role": "train", "models": ["m1"]}, "e1": {"role": "test", "models": []}, "p1": {"role": "personalisation", "models": []}, "old": {"role": "test", "models": [], "live": False}}
    led = [{"dataset": "popsign-v2.1", "recording": "a", "signer": "google:s1", "uses": ["t1"]}, {"dataset": "popsign-v2.1", "recording": "b", "signer": "google:s2", "uses": ["e1"]}, {"dataset": "popsign-v2.1", "recording": "c", "signer": "google:s1", "uses": ["p1"]}, {"dataset": "popsign-v2.1", "recording": "d", "signer": "google:s4", "uses": ["old"]}]
    held = {"signers": [{"ids": ["google:s9"]}], "recordings": [{"dataset": "popsign-v2.1", "ids": ["z"]}], "datasets": [{"dataset": "sem-lex", "reason": "next test"}]}

    def go(self, purpose, f, signer, dataset="popsign-v2.1", model=None):
        return {(x["level"], x["rule"].split(":")[0]) for x in protect.check([{"dataset": dataset, "file": f + ".mp4", "signer": signer}], purpose, model, self.led, self.use, self.held)}

    def test_training_plan(self):
        self.assertIn(("error", "recording belongs to an evaluation or development set"), self.go("train", "c", "s1")); self.assertIn(("error", "signer is in a test set"), self.go("train", "new", "s2")); self.assertIn(("error", "signer is reserved"), self.go("train", "new", "s9"))
        self.assertIn(("error", "recording is reserved"), self.go("train", "z", "s7")); self.assertIn(("error", "dataset is reserved"), self.go("train", "q", "1", "sem-lex")); self.assertEqual(self.go("train", "new", "s7"), set())

    def test_finished_tests_only_warn(self):
        self.assertEqual(self.go("train", "d", "s4"), {("warning", "recording was in a finished evaluation or development set"), ("warning", "signer was in a finished test set")})

    def test_same_person_across_google_datasets(self): self.assertIn(("error", "signer is in a test set"), self.go("train", "phrase", "s2", "fsboard-daun-v3"))

    def test_evaluation_plan(self):
        self.assertIn(("error", "m1 was trained on this recording"), self.go("test", "a", "s1", model="m1")); self.assertIn(("error", "m1 was trained on this signer"), self.go("test", "new", "s1", model="m1")); self.assertEqual(self.go("test", "new", "s7", model="m1"), set())
        with self.assertRaises(ValueError): self.go("test", "a", "s1", model="typo")


class Committed(unittest.TestCase):
    """The files in the repository have to agree with each other."""
    def test_reserve_is_untouched(self):
        led = protect.ledger(); used = {(e["dataset"], e["recording"]) for e in led}; r = protect.reserve(); self.assertTrue(r["signers"])
        slovo = set(next(p["ids"] for p in r["signers"] if p["dataset"] == "slovo")); self.assertFalse(slovo & {e["signer"] for e in led})
        for p in r["recordings"]: self.assertFalse({(p["dataset"], i) for i in p["ids"]} & used)

    def test_ledger(self):
        known = protect.uses(); led = protect.ledger(); self.assertTrue(all(u in known for e in led for u in e["uses"])); n = {}
        for e in led:
            for u in e["uses"]: n[u] = n.get(u, 0) + 1
        self.assertEqual(n, {k: v["recordings"] for k, v in known.items()})

    def test_manifests(self):
        d = os.path.join(protect.ROOT, "manifests"); files = [f for f in os.listdir(d) if f.endswith(".jsonl.gz")]; self.assertTrue(files)
        for f in files:
            rows = manifest.read(os.path.join(d, f)); self.assertEqual(manifest.validate(rows), []); bad = [x for x in protect.check([r for r in rows if r["training_eligible"]], "train") if x["level"] == "error"]; self.assertEqual(bad, [])
            self.assertTrue(all(r["licence_track"] in ("L", "SA", "R") for r in rows if r["training_eligible"]))

    def test_registry(self):
        from signdata import registry
        rows, lic = registry.load(), registry.licences(); self.assertEqual(registry.problems(rows, lic), []); d = os.path.join(REPO, "docs", "data")
        for name, text in zip(("DATASET_REGISTRY.md", "LICENCE_MATRIX.md"), registry.tables(rows, lic)): self.assertEqual(open(os.path.join(d, name), encoding="utf-8").read(), text, "run: python -m signdata render-docs")


class SlovoPlan(unittest.TestCase):
    def test_reserved_and_exposed_people_stay_out(self):
        held = protect.reserve()["signers"]; me = protect.identity("slovo", "u1"); lines = ["attachment_id\ttext\tuser_id\ttrain"] + [f"{i}\t{t}\t{u}\t{tr}" for i, t, u, tr in (("a", "x", "u1", "True"), ("b", "x", "u2", "True"), ("c", "x", "u2", "False"), ("d", "no_event", "u2", "True"), ("e", "y", "u2", "False"))]
        with tempfile.TemporaryDirectory() as d, mock.patch.object(protect, "reserve", lambda: {"signers": [{"dataset": "slovo", "ids": [me]}]}):
            f = os.path.join(d, "a.csv"); open(f, "w").write("\n".join(lines)); rows = plans.slovo(f)
        self.assertEqual({r["signer"] for r in rows}, {"u2"}); self.assertEqual(sorted(r["label_original"] for r in rows), ["x", "y"]); self.assertTrue(held)


class OtherPlans(unittest.TestCase):
    def test_fsboard_windows_stay_inside_the_clip(self):
        c = lambda n, who, **k: {"clipFilename": f"{who}_0_{n}.mp4", "signerId": who, "phrase": "p", "clipFileSize": 5, "clipStartTimeS": 10., "clipEndTimeS": 20., **k}; held = next(i for p in protect.reserve()["signers"] if p["dataset"].startswith("fsboard") for i in p["ids"]).split(":")[1]
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "m.json"); json.dump([c(i, "zz01") for i in range(9)] + [c(1, held), c(1, "zz02", clipFileSize=1e8), c(1, "zz03", clipEndTimeS=12.)], open(f, "w")); rows = plans.fsboard(f, per_signer=4); self.assertEqual(rows, plans.fsboard(f, per_signer=4))
        self.assertEqual([r["signer"] for r in rows], ["zz01"] * 4)
        for r in rows: self.assertTrue(1 <= r["window_dur"] <= 3 and 0 <= r["window_start"] and r["window_start"] + r["window_dur"] <= 10)

    def test_popsign_offers_only_unused_recordings(self):
        used = next(e for e in protect.ledger() if e["dataset"] == "popsign-v2.1" and e["uses"] == ["v4-train-pop"]); who = used["signer"].split(":")[1]; r = lambda f, sign="car", split="train": {"split": split, "sign": sign, "file": f + ".mp4", "signer": who, "url": "u"}; held = next(s for g in vocab.policy()["unknown_signs"].values() for s in g)
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "i.json"); json.dump([r(used["recording"]), r("new1"), r("new2"), r("new3"), r("x", held), r("y", split="test")], open(f, "w")); rows = plans.popsign(f)
        self.assertEqual(len(rows), 2); self.assertTrue({x["file"] for x in rows} <= {"new1.mp4", "new2.mp4", "new3.mp4"})

    def test_clean_reports_what_it_removes(self):
        e = next(e for e in protect.ledger() if "adapt4-new" in e["uses"] and "v4-train-pop" in e["uses"]); rows = [{"dataset": "popsign-v2.1", "file": e["recording"] + ".mp4", "signer": e["signer"]}, {"dataset": "popsign-v2.1", "file": "fresh.mp4", "signer": e["signer"]}]
        keep, drop = plans.clean(rows); self.assertEqual([r["file"] for r in keep], ["fresh.mp4"]); self.assertTrue(drop[0]["removed_because"])


class Swl(unittest.TestCase):
    def frames(self, w, h, n=40):
        """Two hands seen by a w x h camera, as the release stores them."""
        def rec(**k): r = swl.Record(); r.__dict__.update(k); return r
        P = lambda a, v=None: [rec(x=float(q[0]), y=float(q[1]), z=float(q[2]), visibility=v) for q in a]; out = []; base = hand(0, 0, .09) * [1, 1, 1] + np.array([[.01 * (i % 3), 0, .005 * (i % 4)] for i in range(21)])
        for t in range(n):
            im = lambda cx: np.stack([cx + base[:, 0] * 900 / w, .5 + base[:, 1] * 900 / h, base[:, 2]], -1); body = np.full((33, 3), .5); body[11], body[12], body[15], body[16] = (.7, .4, 0), (.3, .4, 0), im(.7)[0], im(.3)[0]
            out.append({"hands": rec(hand_landmarks=[P(im(.3)), P(im(.7))], hand_world_landmarks=[P(base), P(base)], handedness=[[rec(category_name="Right", score=.9)], [rec(category_name="Left", score=.9)]]), "pose": rec(pose_landmarks=[P(body, .9)], pose_world_landmarks=[P(body, .9)])})
        return out

    def test_shape_and_identity(self):
        for name, (w, h) in (("9:16", (1080, 1920)), ("4:3", (640, 480)), ("16:9", (1280, 720))):
            ow, oh, res, info = swl.convert(self.frames(w, h), None); self.assertEqual((info["image_shape"], info["frames"], info["hand_count"]), (name, 20, 2)); self.assertEqual((ow, oh), swl.SHAPES[name]); self.assertTrue((res["left_right"] == [1, 0]).all())

    def test_a_pickle_cannot_run_code(self):
        import pickle
        class Evil:
            def __reduce__(self): return os.getcwd, ()
        with self.assertRaisesRegex(pickle.UnpicklingError, "refused"): swl.safe_load(pickle.dumps(Evil()))
        self.assertEqual(swl.safe_load(pickle.dumps([1, {"a": 2.5}])), [1, {"a": 2.5}])

    def test_sessions_are_reserved_whole(self):
        r = [str(10 ** 15 + s * 10 ** 10 + i * 10 ** 7) for s in range(60) for i in range(3)] + ["recX"]; ses = swl.sessions(r); self.assertEqual(len(set(ses.values())), 61); self.assertEqual(ses["recX"], "reference"); held = set(swl.reserved(r)); self.assertTrue(0 < len(held) < 90)
        self.assertFalse({ses[x] for x in held} & {ses[x] for x in r if x not in held})


def rig(frames=60, fps=60, scale=1., drop=()):
    """A minimal Mixamo-like skeleton: arms straight down at first, both forearms raised in the middle."""
    B = mocap.B; bones, parents, rest = [], [], {}
    def add(n, parent, t): bones.append(B + n); parents.append(bones.index(B + parent) if parent else -1); rest[B + n] = {"t": [v * scale for v in t], "q": [0, 0, 0, 1]}
    add("Hips", None, (0, 100, 0)); add("Spine", "Hips", (0, 45, 0)); add("Head", "Spine", (0, 15, 0))
    for s, x in (("Left", 1), ("Right", -1)):
        add(s + "Arm", "Spine", (18 * x, 0, 0)); add(s + "ForeArm", s + "Arm", (0, -28, 0)); add(s + "Hand", s + "ForeArm", (0, -25, 0)); add(s + "UpLeg", "Hips", (9 * x, 0, 0)); add(s + "Leg", s + "UpLeg", (0, -45, 0)); add(s + "Foot", s + "Leg", (0, -45, 0))
        for i, f in enumerate(mocap.FINGERS):
            for k in (1, 2, 3): add(f"{s}Hand{f}{k}", f"{s}Hand" if k == 1 else f"{s}Hand{f}{k - 1}", ((i - 2) * 2, -8, 0) if k == 1 else (0, -3, 0))
    q = {b: [[0, 0, 0, 1]] * frames for b in bones}; bend = -math.radians(150) / 2; up = [math.sin(bend), 0, 0, math.cos(bend)]
    for s in ("Left", "Right"): q[f"{B}{s}ForeArm"] = [up if frames // 4 <= t < 3 * frames // 4 else [0, 0, 0, 1] for t in range(frames)]
    keep = [i for i, b in enumerate(bones) if b[len(B):] not in drop]; names = [bones[i] for i in keep]
    return {"id": "t", "frames": frames, "fps": fps, "bones": names, "parents": [names.index(bones[parents[i]]) if parents[i] >= 0 else -1 for i in keep], "rest": rest, "quats": {b: q[b] for b in names}, "hips_pos": [[0, 100 * scale, 0]] * frames}


class Mocap(unittest.TestCase):
    def test_render(self):
        w, h, res, info = mocap.render(rig()); hands = res["hands"]; seen = np.isfinite(hands[..., 0, 0]).all(1); self.assertTrue(seen.any()); self.assertEqual(info["usage"]["hands"], 2)
        self.assertTrue((hands[seen, 0, 0, 0] > .5).all() and (hands[seen, 1, 0, 0] < .5).all(), "the signer's left hand is on the image's right"); self.assertLess(len(hands), 15)

    def test_metres_equal_centimetres(self): np.testing.assert_allclose(mocap.world(rig())[0], mocap.world(rig(scale=.01))[0], atol=1e-6)

    def test_slow_labels_are_read_as_60(self): self.assertEqual(mocap.timebase({"fps": 25})[0], 60); self.assertEqual(mocap.timebase({"fps": 60}), (60., "published"))

    def test_broken_files_are_refused_with_a_reason(self):
        with self.assertRaisesRegex(ValueError, "bones missing"): mocap.render(rig(drop=("RightHandRing1", "RightHandRing2", "RightHandRing3")))
        with self.assertRaisesRegex(ValueError, "only 10 frames"): mocap.render(rig(frames=10))


class Vocabulary(unittest.TestCase):
    pol = {"merges": {"CAR": ["car", "drive"]}, "unknown_signs": {"g": ["held"]}, "merge_candidates_resolved_on_validation_only": []}

    def test_same_word_is_only_a_candidate(self):
        idx = [{"sign": "car", "split": "train", "signer": "1"}, {"sign": "drive", "split": "train", "signer": "2"}, {"sign": "held", "split": "train", "signer": "1"}]
        mo = lambda g, s=2: {"gloss": g, "hand_count": s, "split": "training", "provenance": {"zip_member": "a/Lexicon/x"}}
        rows, new, more = vocab.coverage(["CAR", "DOG"], idx, {"CAR1": (5, 3), "CAR2": (4, 2), "TREE1": (1, 1)}, [mo("Dog"), mo("Tree"), mo("held")], self.pol); r = {x["class"]: x for x in rows}
        self.assertEqual((r["CAR"]["popsign_train_clips"], r["CAR"]["aslc_status"], r["DOG"]["mocap_status"]), (2, "ambiguous", "candidate")); self.assertTrue(r["CAR"]["needs_signer_review"]); self.assertEqual({x["word"]: x["held_unknown_sign"] for x in new}, {"Tree": False, "held": True}); self.assertEqual(more["in_both"], 1)


class Handler(http.server.SimpleHTTPRequestHandler):
    """SimpleHTTPRequestHandler with byte ranges."""
    def log_message(self, *a): pass

    def do_HEAD(self): self.send_error(403) if self.path == "/no" else super().do_HEAD()

    def do_GET(self):
        if self.path == "/no": self.send_error(403); return
        data = open(self.translate_path(self.path), "rb").read(); r = self.headers.get("Range")
        if r:
            a, b = r.split("=")[1].split("-"); a = int(a); b = min(int(b or len(data) - 1), len(data) - 1)
            if a >= len(data): self.send_error(416); return
            self.send_response(206); self.send_header("Content-Range", f"bytes {a}-{b}/{len(data)}"); data = data[a:b + 1]
        else: self.send_response(200)
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)


class Fetch(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); self.src, self.out = os.path.join(self.d.name, "src"), os.path.join(self.d.name, "out"); os.makedirs(self.src); self.data = os.urandom(300_000); open(os.path.join(self.src, "f.bin"), "wb").write(self.data)
        self.s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=self.src)); threading.Thread(target=self.s.serve_forever, daemon=True).start(); self.url = f"http://127.0.0.1:{self.s.server_port}/"
        self.env = mock.patch.dict(os.environ, {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}); self.env.start()

    def tearDown(self): self.env.stop(); self.s.shutdown(); self.s.server_close(); self.d.cleanup()

    def test_resume_and_cache(self):
        import hashlib
        sha = hashlib.sha256(self.data).hexdigest(); dest = os.path.join(self.out, "f.bin"); os.makedirs(self.out); open(dest + ".partial", "wb").write(self.data[:1000])
        self.assertFalse(fetch.download(self.url + "f.bin", dest, sha)["cached"]); self.assertEqual(open(dest, "rb").read(), self.data); self.assertTrue(fetch.download(self.url + "f.bin", dest, sha)["cached"])

    def test_parts(self):
        import hashlib
        dest = os.path.join(self.out, "p.bin"); os.makedirs(self.out); open(dest + ".part1of3", "wb").write(self.data[100_000:150_000])
        r = fetch.download_parts(self.url + "f.bin", dest, md5=hashlib.md5(self.data).hexdigest(), parts=3); self.assertEqual(open(dest, "rb").read(), self.data); self.assertEqual(r["sha256"], hashlib.sha256(self.data).hexdigest()); self.assertEqual(os.listdir(self.out), ["p.bin"])
        with self.assertRaisesRegex(RuntimeError, "integrity"): fetch.download_parts(self.url + "f.bin", dest + "2", md5="0" * 32, parts=2)

    def test_bad_checksum_is_kept_aside(self):
        dest = os.path.join(self.out, "f.bin")
        with self.assertRaisesRegex(RuntimeError, "integrity"): fetch.download(self.url + "f.bin", dest, "0" * 64)
        self.assertTrue(os.path.exists(dest + ".bad") and not os.path.exists(dest))

    def test_refusal_is_not_retried(self):
        with self.assertRaises(fetch.Refused): fetch.download(self.url + "no", os.path.join(self.out, "x"))
        with self.assertRaises(fetch.Refused): fetch.RemoteFile(self.url + "no")

    def test_zip_member(self):
        with zipfile.ZipFile(os.path.join(self.src, "z.zip"), "w") as z: z.writestr("a/b.txt", b"hello"); z.writestr("big", self.data)
        self.assertEqual(fetch.zip_member(self.url + "z.zip", "a/b.txt"), b"hello")
        import hashlib
        dest = os.path.join(self.out, "b.txt"); self.assertFalse(fetch.extract_member(self.url + "z.zip", "a/b.txt", dest, hashlib.sha256(b"hello").hexdigest())["cached"]); self.assertEqual(open(dest, "rb").read(), b"hello")
        with self.assertRaisesRegex(RuntimeError, "integrity"): fetch.extract_member(self.url + "z.zip", "a/b.txt", dest + "2", "0" * 64)

    def test_record_once(self):
        r = {"path": os.path.join(self.out, "d", "f"), "bytes": 1, "sha256": "x"}
        for _ in range(2): fetch.record(self.out, "d", "1", "u", r)
        self.assertEqual(len(open(os.path.join(self.out, "d", "acquired.jsonl")).readlines()), 1)


if __name__ == "__main__": unittest.main()
