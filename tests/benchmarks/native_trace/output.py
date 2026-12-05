"""Common capture locations, input identities and output formats."""
import csv
import hashlib
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "bmsx/native-trace"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def table(title, cols, rows):
    return [f"\n## {title}\n", "| " + " | ".join(cols) + " |", "|" + "---|" * len(cols),
            *["| " + " | ".join(str(x).replace("|", "\\|") for x in row) + " |" for row in rows]]


def save_table(path, cols, rows):
    with path.open("w") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(cols)
        w.writerows(rows)
