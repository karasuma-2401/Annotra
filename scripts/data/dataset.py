"""Immutable Studio pilot batches. Validate locally before any publication."""

import argparse
import json
import re
import shutil
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

from backend.domain.model import digest, load_project, merged_record, parse_manifest


def stage(source, batch, root, *, calibration=False):
    if not re.fullmatch(r"[\w.-]{1,64}", batch) or batch in {".", ".."}:
        raise ValueError("Invalid batch")
    _, items = load_project(source)
    counts = Counter()
    seen = set()
    root.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=root) as tmp:
        work = Path(tmp)
        for item in items.values():
            if item.get("split", "train") not in {
                "train",
                "dev",
                "validation",
                "pilot",
            }:
                raise ValueError("Only approved pilot/train/dev/validation inputs")
            if calibration:
                if item.get("subsets") or item.get("split") not in (
                    "dev",
                    "train",
                    "pilot",
                ):
                    raise ValueError(
                        "Calibration requires a separate pilot/train/dev manifest without protected subsets"
                    )
                item.update(mode="independent", proposals=[], calibration=True)
                for field in ("method", "run", "report_sha256"):
                    item.pop(field, None)
            item["batch"] = batch
            counts[item["mode"]] += 1
            pair = tuple((k, v["sha256"]) for k, v in sorted(item["images"].items()))
            if pair in seen or len({v for _, v in pair}) != len(pair):
                raise ValueError("Duplicate sample or identical pair")
            seen.add(pair)
            for info in item["images"].values():
                path = (source.parent / info["file"]).resolve()
                if (
                    not path.is_relative_to(source.parent.resolve())
                    or path.stat().st_size > 32 * 1024 * 1024
                ):
                    raise ValueError("Invalid file")
                name = info["sha256"] + ".img"
                if not (work / name).exists():
                    shutil.copyfile(path, work / name)
                info["file"] = name
        data = json.dumps(list(items.values()), sort_keys=True).encode()
        sha, _ = parse_manifest(data)
        manifest = work / "manifest.json"
        manifest.write_bytes(data)
        load_project(manifest)
        target = root / sha
        if target.exists():
            if load_project(target / "manifest.json")[0] != sha:
                raise ValueError("Corrupt version")
        else:
            work.rename(target)
    return {
        "version": sha,
        "batch": batch,
        "samples": len(items),
        "modes": dict(counts),
        "unique_images": len(list(target.glob("*.img"))),
    }


def verify_release(bundle, source):
    sha, items = load_project(source)
    if sha != bundle.get("manifest_sha256"):
        # R2 uses a canonical manifest containing verified dimensions.
        canonical = json.dumps(list(items.values()), sort_keys=True).encode()
        sha = digest(canonical)
    records = bundle["records"]
    raw = json.dumps(
        records, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()
    if (
        bundle.get("sandbox") is not True
        or sha != bundle["manifest_sha256"]
        or digest(raw) != bundle["records_sha256"]
    ):
        raise ValueError("Manifest or checksum mismatch")
    if "selected" in bundle or "selected_sha256" in bundle:
        selected = bundle["selected"]
        if (
            digest(json.dumps(selected, sort_keys=True, separators=(",", ":")).encode())
            != bundle["selected_sha256"]
            or len(selected) != len(items)
            or bundle["incomplete"]
            or len(records) != 2 * len(items)
        ):
            raise ValueError("Invalid locked bundle")
        for idx, (key, row) in enumerate(zip(items, selected)):
            decision = row["decision"]
            pair = records[2 * idx : 2 * idx + 2]
            expected_steps = (
                ["independent_A", "independent_B"]
                if items[key]["mode"] == "independent"
                else ["step1", "reviewed"]
            )
            if any(
                rec["label"].get("pair_id", rec["label"].get("image_id")) != key
                or rec["label"]["annotation"]["step"] != step
                for rec, step in zip(pair, expected_steps)
            ):
                raise ValueError("Incorrect source order")
            selected_record = (
                merged_record(items[key], pair, decision)
                if decision["choice"] == "merged"
                else pair[int(decision["choice"] == "right")]
            )
            if (
                row["id"] != key
                or decision["name"] != key
                or not decision["reason"].strip()
                or decision["choice"] not in ("left", "right", "merged")
                or row["record"] != selected_record
                or row["record"]["label"].get(
                    "pair_id", row["record"]["label"].get("image_id")
                )
                != key
            ):
                raise ValueError("Decision mismatch")
    from backend.domain.model import Draft, check, render

    groups = {}
    for record in records:
        label = record["label"]
        key = label.get("pair_id", label.get("image_id"))
        it = items[key]
        step = label["annotation"]["step"]
        expected = (
            ("independent_A", "independent_B")
            if it["mode"] == "independent"
            else ("step1", "reviewed")
        )
        if step not in expected or step in groups.setdefault(key, {}):
            raise ValueError("Invalid step")
        if (
            record["images"] != {side: x["sha256"] for side, x in it["images"].items()}
            or record["ontology"] != it["ontology"]
            or record["run"] != it.get("run")
            or record["report_sha256"] != it.get("report_sha256")
        ):
            raise ValueError("Source mismatch")
        d = Draft.model_validate(record["draft"])
        check(d, it, step == "reviewed", True)
        groups[key][step] = (d, label)
    for key, steps in groups.items():
        if len(steps) != 2:
            raise ValueError("Missing partner")
        authors = set()
        for step, (d, label) in steps.items():
            users = label["annotation"]["annotators"]
            if len(users) != (2 if step == "reviewed" else 1):
                raise ValueError("Invalid authors")
            seconds = d.seconds
            if step == "reviewed":
                first, first_label = steps["step1"]
                if users[:1] != first_label["annotation"]["annotators"]:
                    raise ValueError("Invalid reviewer")
                seconds += first.seconds
            authors.add(users[-1])
            if (
                json.loads(json.dumps(render(items[key], d, step, users, seconds / 60)))
                != label
            ):
                raise ValueError("Label mismatch")
        if len(authors) != 2:
            raise ValueError("Duplicate author")
    if len(groups) + bundle["incomplete"] != len(items):
        raise ValueError("Coverage mismatch")
    return {
        "complete": len(groups),
        "incomplete": bundle["incomplete"],
        "sandbox": True,
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("manifest", type=Path)
    choice = cli.add_mutually_exclusive_group(required=True)
    choice.add_argument("--batch")
    choice.add_argument("--verify", type=Path)
    cli.add_argument("--calibration", action="store_true")
    args = cli.parse_args()
    if args.calibration and not args.batch:
        cli.error("--calibration requires --batch")
    print(
        json.dumps(
            stage(
                args.manifest,
                args.batch,
                Path("private/datasets"),
                calibration=args.calibration,
            )
            if args.batch
            else verify_release(json.loads(args.verify.read_bytes()), args.manifest)
        )
    )
