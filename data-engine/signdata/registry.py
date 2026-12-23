"""The dataset registry: search, checks, the licence tables in docs/data, and downloads of openly licensed files."""
import collections, json, os

from . import REPO, ROOT, data_home

TIERS = {1: "public and explicitly usable", 2: "usable under research conditions", 3: "needs an application, account or agreement", 4: "reachable, licence unclear", 5: "unavailable or unsuitable"}
STAGES = ("discovered", "accessible", "downloaded", "processed", "training_ready")
LEVELS = {"read": "licence or terms page read", "card": "dataset card read", "repo": "recorded by an earlier SignRelay sprint", "search": "search result only", "none": "not checked"}
# ISO 639-3, checked against the code table. x- codes are ours, for languages that have none.
LANGUAGES = {"aed": "Argentine", "ase": "American", "asf": "Auslan", "bfi": "British", "bzs": "Brazilian (Libras)", "csl": "Chinese", "dse": "Dutch", "fsl": "French", "gse": "Ghanaian", "gsg": "German", "icl": "Icelandic", "ins": "Indian", "ise": "Italian", "jsl": "Japanese", "kvk": "Korean",
             "nsp": "Nepalese", "pks": "Pakistan", "rsl": "Russian", "sdl": "Saudi Arabian", "sfb": "French Belgian", "ssp": "Spanish", "tsm": "Turkish", "tsq": "Thai", "xml": "Malaysian", "xms": "Moroccan", "x-emirati": "Emirati", "x-bangla": "Bangla", "x-arabic": "Arabic, country not stated",
             "mul": "several", "zxx": "none (gesture)"}
FIELDS = ("id", "name", "languages", "kind", "owner", "url", "publication", "facts", "signers", "setting", "both_hands", "licence_id", "licence_evidence", "tier", "access", "stage", "identifiable_people", "consent", "overlap", "use", "next_step")

# Files that need no login and no accepted terms. sha256 is checked where it is known; otherwise the first download records it.
SOURCES = {
    "slma": [("https://github.com/StudioGalt/Sign-Language-Mocap-Archive/releases/download/2026-12-01/SLMA-2026-12-01-json.zip", "slma/json.zip", "5c775c941d31710fcccaa69743451b94ff0de09641a398615f3465cef61aaff3")],
    "slovo": [("https://rndml-team-cv.obs.ru-moscow-1.hc.sbercloud.ru/datasets/slovo/slovo.zip#annotations.csv", "slovo/annotations.csv", "8e5595d6431974dd7e93ad21f41dec0401c0e8686bcafbdc093c5edebbdfba49")],
    "fsboard-dmk-v3": [("https://signdata.cc.gatech.edu/data/fsboard/dmk_v3/metadata/dmk_v3-train.json", "fsboard/dmk_v3-train.json", "fcabb89d682fbc31af1427d120c7c228ac6a4cebe69cbf2b5b6d793a1782f4fc")],
    "swl-lse": [("https://zenodo.org/api/records/13691887/files/ANNOTATIONS.zip/content", "swl/ANNOTATIONS.zip", "3597eaea816d57b8c8ef4686c5a8a39fedc65febbab178dea1f7b12d7cbe25be"),
                ("https://zenodo.org/api/records/13691887/files/videos_ref_annotations.csv/content", "swl/videos_ref_annotations.csv", "45350fe557548e7ed0cbef4f84dd639608ed6e1b73fc896d469bf1152a771318"),
                ("https://zenodo.org/api/records/13691887/files/MEDIAPIPE.zip/content", "swl/MEDIAPIPE.zip", "06c8592b3fd1aa821a0d572f437f81ac654ae3fdc8ac975c4e336e5b767a9249")],
}
LARGE = {"swl/MEDIAPIPE.zip"}      # fetched over four connections
NOTES = {"slovo": "Clips are read one at a time from the 16 GB archive by `signdata extract`, so the archive itself is never downloaded."}


def load(): return [json.loads(x) for x in open(os.path.join(ROOT, "registry", "datasets.jsonl"), encoding="utf-8")]


def licences(): return json.load(open(os.path.join(ROOT, "registry", "licences.json")))["licences"]


def problems(rows, lic):
    out = []; ids = collections.Counter(r.get("id") for r in rows)
    for r in rows:
        bad = lambda m: out.append(f"{r.get('id')}: {m}")
        if set(r) != set(FIELDS): bad(f"fields differ: {sorted(set(r) ^ set(FIELDS))}"); continue
        if ids[r["id"]] > 1: bad("duplicate id")
        if r["licence_id"] not in lic: bad("unknown licence"); continue
        if not r["languages"] or set(r["languages"]) - set(LANGUAGES): bad("unknown language code")
        if r["tier"] not in TIERS: bad("unknown tier")
        if r["stage"] not in STAGES: bad("unknown stage")
        if r["licence_evidence"]["level"] not in LEVELS: bad("unknown evidence level")
        if not r["url"].startswith("https://"): bad("url is not https")
        track = lic[r["licence_id"]]["track"]
        if r["tier"] == 1 and track not in ("L", "SA"): bad("tier 1 needs a licence that allows use without research conditions")
        if r["stage"] == "training_ready" and track == "none": bad("training_ready without a licence that allows training")
        if r["licence_evidence"]["level"] == "none" and r["tier"] == 1: bad("tier 1 without any licence evidence")
        if r["tier"] == 3 and r["access"] == "open": bad("tier 3 but open access")
    return out


def find(rows, lic, words=(), language=None, tier=None, track=None, status=None):
    text = lambda r: (json.dumps(r, ensure_ascii=False) + " ".join(LANGUAGES[l] for l in r["languages"])).lower()
    return [r for r in rows if all(w.lower() in text(r) for w in words) and (not language or language in r["languages"]) and (not tier or r["tier"] == tier)
            and (not track or lic[r["licence_id"]]["track"] == track) and (not status or r["stage"] == status)]


def cli(a):
    rows, lic = load(), licences()
    if a.check: bad = problems(rows, lic); print("\n".join(bad) or f"{len(rows)} entries, no problem"); return int(bool(bad))
    hit = find(rows, lic, a.query, a.language, a.tier, a.track, a.status)
    if a.json: print(json.dumps(hit, indent=1, ensure_ascii=False)); return 0
    for r in hit: print(f"{r['id']:26} tier {r['tier']}  {lic[r['licence_id']]['track']:4} {r['stage']:14} {','.join(r['languages']):10} {r['name']}")
    print(len(hit), "of", len(rows)); return 0


def acquire(a):
    from . import fetch
    entry = next((r for r in load() if r["id"] == a.dataset), None)
    if not entry: raise SystemExit(f"unknown dataset {a.dataset}")
    if a.dataset not in SOURCES: raise SystemExit(f"{entry['name']}: no automatic download. Tier {entry['tier']} ({TIERS[entry['tier']]}). {entry['next_step']}")
    for url, dest, sha in SOURCES[a.dataset]:
        whole, _, member = url.partition("#"); dest = os.path.join(data_home(), dest)      # url#member: one file inside a remote zip
        r = fetch.extract_member(whole, member, dest, sha) if member else fetch.download_parts(url, dest, sha) if os.path.relpath(dest, data_home()) in LARGE else fetch.download(url, dest, sha256=sha); fetch.record(data_home(), a.dataset, None, url, r); print(json.dumps(r))
    if a.dataset in NOTES: print(NOTES[a.dataset])
    return 0


yn = lambda v: "yes" if v is True else "no" if v is False else "unknown"
cell = lambda s: str(s if s is not None else "").replace("|", "/").replace("\n", " ")


def tables(rows, lic):
    reg = ["# Dataset registry", "", "Written by `python -m signdata render-docs` from `data-engine/registry/datasets.jsonl`. Edit that file, not this one.", "",
           "Figures come from the publishers. They were checked against files only for the datasets marked `training_ready`. A licence whose evidence is \"search\" or \"none\" must be read at the source before anyone downloads.", ""]
    for t in TIERS:
        rr = sorted((r for r in rows if r["tier"] == t), key=lambda r: (r["languages"], r["id"])); reg += [f"## Tier {t}: {TIERS[t]} ({len(rr)})", "", "| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |", "|---|---|---|---|---|---|---|"]
        reg += [f"| [{cell(r['name'])}]({r['url']}) | {', '.join(LANGUAGES[l] for l in r['languages'])} | {cell(r['facts'])} | {cell(r['signers'] or '')} | {cell(r['both_hands'])} | {r['stage']} | {cell(r['next_step'])} |" for r in rr] + [""]
    m = ["# Licence matrix", "", "Written by `python -m signdata render-docs`. This is an engineering reading of each licence, not legal advice. \"Unknown\" is treated as \"no\" by the pipeline.", "",
         "Tracks: **L** may ship with attribution. **SA** share-alike, the owner decides before weights ship. **R** research only, weights never ship. **none** no training.", "",
         "| Dataset | Owner | Licence | Track | Research | Commercial | Redistribute | Derivatives | Attribution | People identifiable | Consent | Evidence |", "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in sorted(rows, key=lambda r: (r["tier"], r["id"])):
        l = lic[r["licence_id"]]; name = f"[{cell(l['name'])}]({l['url']})" if l["url"] else cell(l["name"])
        m.append(f"| {r['id']} | {cell(r['owner'])} | {name} | {l['track']} | {yn(l['research'])} | {yn(l['commercial'])} | {yn(l['redistribute'])} | {yn(l['derivatives'])} | {yn(l['attribution'])} | {yn(r['identifiable_people'])} | {cell(r['consent'] or 'not stated in what was read')} | {LEVELS[r['licence_evidence']['level']]}: {cell(r['licence_evidence']['source'])} |")
    m += ["", "## Licence notes", ""] + [f"- **{cell(l['name'])}**: {l['note']}" for l in lic.values() if l.get("note")]
    return "\n".join(reg).rstrip() + "\n", "\n".join(m) + "\n"


def render(a=None):
    rows, lic = load(), licences(); bad = problems(rows, lic)
    if bad: raise SystemExit("\n".join(bad))
    d = os.path.join(REPO, "docs", "data"); os.makedirs(d, exist_ok=True)
    for name, text in zip(("DATASET_REGISTRY.md", "LICENCE_MATRIX.md"), tables(rows, lic)):
        open(os.path.join(d, name), "w", encoding="utf-8").write(text); print(name, len(text))
    return 0
