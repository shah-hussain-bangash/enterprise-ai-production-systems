"""Calculate aggregate Zenith pilot metrics from a private case log."""

import argparse
from collections import Counter
import csv
from decimal import Decimal
import json
from pathlib import Path
import re
from statistics import median


FIELDS = (
    "case_id", "cohort", "language", "enquiry_type", "outcome",
    "active_handling_seconds", "rework", "material_human_edit", "assistant_latency_seconds",
    "assistant_attempts", "manual_fallback", "azure_cost_aed",
)
CATEGORIES = {
    "cohort": ("manual", "assisted"),
    "language": ("en", "ar", "mixed", "other"),
    "enquiry_type": ("details", "availability", "viewing"),
    "outcome": ("approved", "incomplete"),
    "rework": ("yes", "no", ""),
    "material_human_edit": ("yes", "no", ""),
    "manual_fallback": ("yes", "no", ""),
}
ASSISTED_FIELDS = FIELDS[7:]
DECIMAL = re.compile(r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)")
QUANTITIES = ("active_handling_seconds", "assistant_latency_seconds", "azure_cost_aed")


def read_cases(handle):
    reader = csv.DictReader(handle, strict=True)
    if not reader.fieldnames or sorted(reader.fieldnames) != sorted(FIELDS):
        raise ValueError("Use the case-log template column names exactly once each.")
    cohorts = {cohort: [] for cohort in CATEGORIES["cohort"]}
    ids = set()
    for row in reader:
        line = reader.line_num
        if None in row or None in row.values():
            raise ValueError(f"Line {line}: wrong number of columns.")
        row = {field: value.strip() for field, value in row.items()}
        if not row["case_id"] or row["case_id"] in ids:
            raise ValueError(f"Line {line}: case ID is blank or repeated.")
        ids.add(row["case_id"])
        for field, allowed in CATEGORIES.items():
            if row[field] not in allowed:
                raise ValueError(f"Line {line}: invalid {field}.")
        if row["cohort"] == "manual" and any(row[field] for field in ASSISTED_FIELDS):
            raise ValueError(f"Line {line}: manual records must leave assisted fields blank.")
        if row["outcome"] == "incomplete" and row["active_handling_seconds"]:
            raise ValueError(f"Line {line}: incomplete records must leave handling time blank.")
        if row["assistant_attempts"] and not re.fullmatch(r"[0-9]+", row["assistant_attempts"]):
            raise ValueError(f"Line {line}: assistant attempts must be a nonnegative integer.")
        for field in QUANTITIES:
            value = row[field]
            if value and not DECIMAL.fullmatch(value):
                raise ValueError(f"Line {line}: {field} must be a nonnegative decimal.")
            row[field] = Decimal(value) if value else None
        cohorts[row["cohort"]].append(row)
    return cohorts


def fixed(value, places=2):
    return None if value is None else format(value, f".{places}f")


def values(cases, field):
    return [case[field] for case in cases if case[field] is not None]


def count_categories(cases, field):
    counts = Counter(case[field] for case in cases)
    return {key: counts[key] for key in CATEGORIES[field]}


def yes_no(cases, field):
    counts = count_categories(cases, field)
    observed = counts["yes"] + counts["no"]
    return {"yes": counts["yes"], "observed": observed, "missing": counts[""],
            "percent": fixed(Decimal(counts["yes"]) * 100 / observed if observed else None)}


def summarize(cohorts):
    report = {}
    medians = {}
    for cohort, cases in cohorts.items():
        outcomes = count_categories(cases, "outcome")
        handling = values(cases, "active_handling_seconds")
        medians[cohort] = median(handling) if handling else None
        report[cohort] = {
            "enrolled": len(cases),
            "outcomes": outcomes,
            "by_language": count_categories(cases, "language"),
            "by_enquiry_type": count_categories(cases, "enquiry_type"),
            "handling_time": {
                "median_minutes": fixed(medians[cohort] / 60 if handling else None),
                "measured": len(handling), "approved_cases_missing_time": outcomes["approved"] - len(handling),
            },
            "first_review_rework": yes_no(cases, "rework"),
        }
    assisted = cohorts["assisted"]
    latency = values(assisted, "assistant_latency_seconds")
    cost = values(assisted, "azure_cost_aed")
    report["assisted"].update({
        "material_human_edits": yes_no(assisted, "material_human_edit"),
        "manual_fallback": yes_no(assisted, "manual_fallback"),
        "assistant_latency": {"median_seconds": fixed(median(latency) if latency else None),
                              "measured": len(latency), "missing": len(assisted) - len(latency)},
        "azure_cost": {"mean_aed": fixed(sum(cost) / len(cost) if cost else None, 6),
                       "measured": len(cost), "missing": len(assisted) - len(cost)},
    })
    manual, assisted_median = medians["manual"], medians["assisted"]
    change = manual - assisted_median if manual is not None and assisted_median is not None else None
    report["observed_time_change"] = {
        "manual_minus_assisted_minutes": fixed(change / 60 if change is not None else None),
        "percent_reduction": fixed(change * 100 / manual if change is not None and manual else None),
    }
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case_log", type=Path)
    args = parser.parse_args()
    try:
        with args.case_log.open(encoding="utf-8-sig", newline="") as handle:
            report = summarize(read_cases(handle))
    except (OSError, UnicodeError, csv.Error, ValueError) as error:
        parser.exit(2, f"Pilot case log: {error}\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
