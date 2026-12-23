"""python -m signdata COMMAND ...   (run from data-engine/, or with PYTHONPATH=data-engine). SIGNDATA_HOME says where data lives."""
import argparse, collections, json, os, sys

from . import REPO, ROOT, data_home


def classes(): return json.load(open(os.path.join(REPO, "public", "models", "asl-v31", "meta.json")))["classes"]


def main(argv=None):
    ap = argparse.ArgumentParser(prog="signdata", description=__doc__); sub = ap.add_subparsers(dest="cmd", required=True); home = data_home()
    add = lambda n, h: sub.add_parser(n, help=h)
    p = add("registry", "search the dataset registry"); p.add_argument("query", nargs="*"); p.add_argument("--language"); p.add_argument("--tier", type=int); p.add_argument("--track"); p.add_argument("--status"); p.add_argument("--json", action="store_true"); p.add_argument("--check", action="store_true", help="validate registry files")
    p = add("render-docs", "write the registry and licence tables to docs/data")
    p = add("acquire", "download a dataset's openly licensed files"); p.add_argument("dataset")
    p = add("plan", "write an extraction plan"); p.add_argument("source", choices=["slovo", "fsboard", "popsign"]); p.add_argument("--n", type=int, default=2400, help="slovo: most clips"); p.add_argument("--per-user", type=int, help="slovo: 60, fsboard: 6 clips per person; popsign: 2 per person and sign"); p.add_argument("--index", help="popsign: listing written by engine-v3/pipeline/list_popsign.py")
    p = add("extract", "video plan -> landmarks"); p.add_argument("plan"); p.add_argument("outdir"); p.add_argument("--workers", type=int, default=4); p.add_argument("--limit", type=int, default=0); p.add_argument("--retry-errors", action="store_true")
    p = add("refresh", "recompute hand identity from stored observations"); p.add_argument("outdir")
    p = add("mocap", "Studio Galt archive -> synthetic landmarks"); p.add_argument("--views", type=int, default=2); p.add_argument("--workers", type=int, default=4)
    p = add("swl", "SWL-LSE's published MediaPipe output -> landmarks"); p.add_argument("--workers", type=int, default=4)
    p = add("manifest", "extracted clips -> manifest, quality report, exclusions"); p.add_argument("source", choices=["slovo", "slma", "fsboard", "swl"]); p.add_argument("--out", default=ROOT)
    p = add("validate", "check manifests against the schema"); p.add_argument("files", nargs="+")
    p = add("check", "leakage check for a plan or manifest"); p.add_argument("file"); p.add_argument("--purpose", choices=["train", "test"], required=True); p.add_argument("--model"); p.add_argument("--dataset"); p.add_argument("--json"); p.add_argument("--clean", help="train only: write the plan without its conflicting rows here, and the removed rows next to it")
    p = add("vocabulary", "coverage of the 523 classes"); p.add_argument("--popsign-index", required=True); p.add_argument("--aslc", required=True, help="folder with ASL Citizen's train/val/test split CSVs"); p.add_argument("--out", default=ROOT)
    a = ap.parse_args(argv)
    if a.cmd == "extract":
        from . import extract
        return extract.run(a.plan, a.outdir, a.workers, a.limit, a.retry_errors)
    if a.cmd == "refresh":
        from . import extract
        extract.refresh(a.outdir)
    if a.cmd == "plan":
        from . import plans
        n = a.per_user; out = os.path.join(home, "plans", a.source + "-train.json")
        rows = plans.slovo(os.path.join(home, "slovo", "annotations.csv"), a.n, n or 60) if a.source == "slovo" else plans.fsboard(os.path.join(home, "fsboard", "dmk_v3-train.json"), n or 6) if a.source == "fsboard" else plans.popsign(a.index, n or 2)
        print(out, plans.write(rows, out))
    if a.cmd == "mocap":
        from . import build
        build.slma_process(os.path.join(home, "slma", "json.zip"), os.path.join(home, "lm", "slma"), tuple(range(a.views)), a.workers)
    if a.cmd == "swl":
        from . import swl
        swl.process(home, os.path.join(home, "lm", "swl"), a.workers)
    if a.cmd == "manifest":
        from . import build
        rows, rep = build.slovo(os.path.join(home, "lm", "slovo"), a.out) if a.source == "slovo" else build.fsboard(os.path.join(home, "lm", "fsboard"), a.out) if a.source == "fsboard" else build.swl(os.path.join(home, "lm", "swl"), a.out) if a.source == "swl" else build.slma(os.path.join(home, "lm", "slma"), a.out, classes())
        print(json.dumps({k: v for k, v in rep.items() if k != "pairs"}, indent=1, ensure_ascii=False))
    if a.cmd == "validate":
        from . import manifest
        bad = [f"{f}: {b}" for f in a.files for b in manifest.validate(manifest.read(f))]; print("\n".join(bad[:50]) or "valid"); return int(bool(bad))
    if a.cmd == "check":
        from . import manifest, protect
        rows = json.load(open(a.file)) if a.file.endswith(".json") else manifest.read(a.file)
        if a.dataset: rows = [{"dataset": a.dataset, **r} for r in rows]
        found = protect.check(rows, a.purpose, a.model); print("\n".join(protect.summary(found, len(rows))))
        if a.json: json.dump(found, open(a.json, "w"), indent=0)
        if a.clean and a.purpose == "train":
            from . import plans
            keep, drop = plans.clean(rows); json.dump(keep, open(a.clean, "w"), ensure_ascii=False); json.dump(drop, open(a.clean + ".removed.json", "w"), ensure_ascii=False); print(f"{len(keep)} rows kept, {len(drop)} removed")
        return int(any(f["level"] == "error" for f in found))
    if a.cmd == "vocabulary":
        from . import vocab
        vocab.main(a.popsign_index, a.aslc, a.out)
    if a.cmd in ("registry", "render-docs", "acquire"):
        from . import registry
        return {"registry": registry.cli, "render-docs": registry.render, "acquire": registry.acquire}[a.cmd](a)
    return 0


if __name__ == "__main__": sys.exit(main())
