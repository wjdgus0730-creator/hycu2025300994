"""Independent standard-library reference, for local QA only.

Usage: python tests/reference_rnd.py path/to/measurement.rnd
No measurement fixture or report is stored in the project.
"""
from __future__ import annotations

import csv
import io
import json
import math
from pathlib import Path
import re
import sys

METRICS = frozenset(("Leq", "LE", "Lmax", "Lmin", "LN1", "LN2", "LN3", "LN4", "LN5"))
NUMBER = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)")


def read_blocks(path):
    data = Path(path).read_bytes()
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        text = data.decode("utf-16")
    else:
        text = data.decode("utf-8-sig")
    blocks = []
    current = None
    for fields in csv.reader(io.StringIO(text)):
        row = [field.strip() for field in fields]
        if not any(row):
            continue
        if row[0] == "Address":
            if current is not None:
                blocks.append(current)
            current = {"settings": {"Address": row[1]}, "metrics": {}, "columns": []}
        elif current is not None and not row[0] and "Main" in row:
            current["columns"] = row[1:-1] if row[-1] == "" else row[1:]
        elif current is not None and row[0] in METRICS:
            values = row[1:-1] if row[-1] == "" else row[1:]
            if len(values) != len(current["columns"]):
                raise ValueError("Metric row length does not match channel header")
            current["metrics"][row[0]] = {
                channel: float(value) if NUMBER.fullmatch(value) else None
                for channel, value in zip(current["columns"], values)
            }
        elif current is not None and len(row) >= 2:
            current["settings"][row[0]] = row[1]
    if current is not None:
        blocks.append(current)
    return blocks


def seconds(text):
    match = re.fullmatch(r"(\d+)d\s+(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if not match:
        raise ValueError("Unsupported measurement duration")
    days, hours, minutes, secs = map(float, match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + secs


def weighted_leq(pairs):
    pairs = [(float(level), float(duration)) for level, duration in pairs if level is not None and duration > 0]
    if not pairs:
        return None
    # Direct integration is deliberately independent of the JS max-shift path.
    return 10 * math.log10(sum(duration * 10 ** (level / 10) for level, duration in pairs) / sum(duration for _, duration in pairs))


def summarize(blocks):
    durations = [seconds(block["settings"]["Measurement Time"]) for block in blocks]
    channels = list(dict.fromkeys(channel for block in blocks for channel in block["columns"]))
    summary = {"recordCount": len(blocks), "durationSeconds": sum(durations), "channels": {}}
    for channel in channels:
        pairs = [(block["metrics"].get("Leq", {}).get(channel), duration) for block, duration in zip(blocks, durations)]
        peaks = [block["metrics"].get("Lmax", {}).get(channel) for block in blocks]
        peaks = [value for value in peaks if value is not None]
        summary["channels"][channel] = {
            "durationWeightedLeq": weighted_leq(pairs),
            "maxLmax": max(peaks) if peaks else None,
            "leqCount": sum(value is not None for value, _ in pairs),
            "validLeqSeconds": sum(duration for value, duration in pairs if value is not None),
        }
    return summary


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python tests/reference_rnd.py measurement.rnd")
    print(json.dumps(summarize(read_blocks(sys.argv[1])), ensure_ascii=False, indent=2))
