import csv
import io
from pathlib import Path
import unittest

from scripts.summarize_property_enquiry_pilot import read_cases, summarize


TEMPLATE = (
    Path(__file__).resolve().parents[1]
    / "docs/case-study/property-enquiry-case-log-template.csv"
)


def run_report(*cases):
    handle = io.StringIO(TEMPLATE.read_text(encoding="utf-8"))
    handle.seek(0, io.SEEK_END)
    fields = TEMPLATE.read_text(encoding="utf-8").strip().split(",")
    writer = csv.DictWriter(handle, fieldnames=fields)
    for case in cases:
        writer.writerow({"language": "en", "enquiry_type": "details", "outcome": "approved", **case})
    handle.seek(0)
    return summarize(read_cases(handle))


class PilotReportTests(unittest.TestCase):
    def test_denominators_keep_missing_values_and_verified_zero_cost_distinct(self):
        report = run_report(
            {"case_id": "manual-a", "cohort": "manual", "active_handling_seconds": "300", "rework": "no"},
            {"case_id": "manual-b", "cohort": "manual", "active_handling_seconds": "420", "rework": "yes"},
            {"case_id": "assisted-a", "cohort": "assisted", "language": "ar",
             "active_handling_seconds": "240", "assistant_latency_seconds": "0",
             "azure_cost_aed": "0", "material_human_edit": "yes", "manual_fallback": "no"},
            {"case_id": "assisted-b", "cohort": "assisted", "outcome": "incomplete", "rework": "yes",
             "azure_cost_aed": "0.08"},
            {"case_id": "assisted-c", "cohort": "assisted", "outcome": "incomplete"},
        )
        self.assertEqual(report["manual"]["first_review_rework"]["percent"], "50.00")
        assisted = report["assisted"]
        self.assertEqual(assisted["enrolled"], 3)
        self.assertEqual(assisted["by_language"]["ar"], 1)
        self.assertEqual(assisted["handling_time"]["measured"], 1)
        self.assertEqual(assisted["first_review_rework"]["observed"], 1)
        self.assertEqual(assisted["material_human_edits"]["observed"], 1)
        self.assertEqual(assisted["assistant_latency"], {
            "median_seconds": "0.00", "measured": 1, "missing": 2,
        })
        self.assertEqual(assisted["azure_cost"], {"mean_aed": "0.040000", "measured": 2, "missing": 1})
        self.assertEqual(report["observed_time_change"], {
            "manual_minus_assisted_minutes": "2.00", "percent_reduction": "33.33",
        })

    def test_zero_baseline_keeps_negative_difference_and_omits_percent(self):
        report = run_report(
            {"case_id": "manual-a", "cohort": "manual", "active_handling_seconds": "0"},
            {"case_id": "assisted-a", "cohort": "assisted", "active_handling_seconds": "60"},
        )
        self.assertEqual(report["observed_time_change"], {
            "manual_minus_assisted_minutes": "-1.00", "percent_reduction": None,
        })
        self.assertIsNone(report["assisted"]["azure_cost"]["mean_aed"])

    def test_blank_template_has_no_measured_results(self):
        report = run_report()
        self.assertEqual(report["manual"]["enrolled"], 0)
        self.assertIsNone(report["manual"]["handling_time"]["median_minutes"])
        self.assertIsNone(report["observed_time_change"]["percent_reduction"])

    def test_invalid_rows_fail_with_line_numbers_and_without_case_ids(self):
        invalid_fields = (
            ({"active_handling_seconds": "-2"}, "nonnegative decimal"),
            ({"azure_cost_aed": "Infinity"}, "nonnegative decimal"),
            ({"outcome": "incomplete", "active_handling_seconds": "24"}, "handling time blank"),
            ({"assistant_attempts": "1.5"}, "nonnegative integer"),
        )
        for fields, message in invalid_fields:
            with self.subTest(fields=fields), self.assertRaisesRegex(ValueError, f"Line 2: .*{message}"):
                run_report({"case_id": "assisted-a", "cohort": "assisted", **fields})
        with self.assertRaisesRegex(ValueError, "Line 3: case ID is blank or repeated"):
            run_report({"case_id": "same-id", "cohort": "manual"},
                       {"case_id": "same-id", "cohort": "assisted"})


if __name__ == "__main__":
    unittest.main()
