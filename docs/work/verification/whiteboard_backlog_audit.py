#!/usr/bin/env python3
"""Read-only trace check for active Whiteboard owner-goal documentation."""

from collections import Counter
from pathlib import Path
import re
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parents[3]
BACKLOG = ROOT / "docs/work/BACKLOG.md"
VALIDATION = ROOT / "docs/work/VALIDATION_MATRIX.md"
WB_ID = re.compile(r"WB-[A-Z0-9-]+$")
LINK = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")


def rows(path: Path, status_column: int) -> tuple[Counter[str], dict[str, str]]:
    counts: Counter[str] = Counter()
    status: dict[str, str] = {}
    for line in path.read_text().splitlines():
        columns = [column.strip() for column in line.split("|")]
        if len(columns) <= status_column or not WB_ID.fullmatch(columns[1]):
            continue
        identifier = columns[1]
        counts[identifier] += 1
        status[identifier] = columns[status_column]
    return counts, status


def checked_docs() -> list[Path]:
    docs = [ROOT / "docs/CONTEXT.md", BACKLOG, VALIDATION]
    docs.extend((ROOT / "docs/work/tickets").glob("WB-*/**/*.md"))
    docs.extend((ROOT / "docs/work/bugs").glob("WB-*/**/*.md"))
    docs.extend((ROOT / "docs/work/verification").glob("2026-12-*.md"))
    return sorted(set(docs))


def broken_links(path: Path) -> list[str]:
    failures = []
    for target in LINK.findall(path.read_text()):
        target = target.strip("<>").split("#", 1)[0].split("?", 1)[0]
        if not target or "://" in target or target.startswith(("mailto:", "data:")):
            continue
        if not (path.parent / unquote(target)).exists():
            failures.append(f"{path.relative_to(ROOT)} -> {target}")
    return failures


def main() -> int:
    backlog_counts, backlog_status = rows(BACKLOG, 4)
    validation_counts, validation_status = rows(VALIDATION, 3)
    errors = [f"duplicate backlog ID: {key}" for key, count in backlog_counts.items() if count > 1]
    errors += [f"duplicate validation ID: {key}" for key, count in validation_counts.items() if count > 1]
    errors += [f"backlog-only: {key}" for key in sorted(backlog_counts.keys() - validation_counts.keys())]
    errors += [f"validation-only: {key}" for key in sorted(validation_counts.keys() - backlog_counts.keys())]
    errors += [
        f"stale backlog status: {key} ready vs validation in_progress"
        for key in sorted(backlog_counts.keys() & validation_counts.keys())
        if backlog_status[key] == "ready" and validation_status[key] == "in_progress"
    ]
    docs = checked_docs()
    for path in docs:
        errors.extend(broken_links(path))
    print(f"Whiteboard trace: backlog={len(backlog_counts)} validation={len(validation_counts)} docs={len(docs)} errors={len(errors)}")
    for error in errors[:40]:
        print(error)
    if len(errors) > 40:
        print(f"... {len(errors) - 40} more errors")
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
