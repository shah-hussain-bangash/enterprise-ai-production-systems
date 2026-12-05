# Zenith property-enquiry response pilot

**Status** Planned. Workplace outcome measurements are pending.

## What the pilot measures

Compare manual and AI-assisted preparation of the first response to an inbound property enquiry. Include enquiries about property details, availability or a viewing. Apply the same eligibility rules in both weeks. Exclude duplicates, spam, quotations and cases outside the chosen channel. Choose one channel and keep the operator pool and reviewer instructions consistent across weeks.

The operator uses the same verified property source and response policy in both weeks. A human checks every draft for property facts, completeness and next steps before it can be sent. The assistant drafts only. Log manual fallback and assistant errors in the assisted cohort.

## Run the two weeks

1. Confirm the workflow owner, approved systems, scope and dates. Use Zenith's approved process for handling live enquiries. Agree on the selected channel, reviewers, timing rules and publication permissions before collecting evidence.
2. Week 1 uses the existing manual workflow. Enrol 20–30 consecutive eligible cases and record time to a reviewer-approved draft and any rework.
3. Week 2 uses assistant drafting with human review. Enrol another 20–30 consecutive eligible cases. Collect the same metrics plus material human edits, assistant latency and attributable Azure usage. Keep retries and fallbacks in the attempted cohort.
4. Check the log for duplicate IDs, missing values and incomplete cases. Compare the channel, operator mix and English, Arabic and mixed-language case counts. Report meaningful differences. Obtain written Zenith approval for the exact aggregate results before adding a results section to the public README.

## Record each case

Copy the [blank CSV](property-enquiry-case-log-template.csv) to approved private storage. Use one row per case and keep case logs and provider usage exports there. Record only a random pilot case ID, categorised attributes and numeric measures. Leave out names, phone numbers, email addresses, property identifiers, prices, enquiry text, prompts and customer attachments.

| Column | What to record |
| --- | --- |
| `case_id` | Unique random study ID. |
| `cohort` | `manual` or `assisted`. |
| `language` | `en`, `ar`, `mixed` or `other`. |
| `enquiry_type` | `details`, `availability` or `viewing`. |
| `outcome` | `approved` or `incomplete`. Retain incomplete cases in enrolled counts. |
| `active_handling_seconds` | Total time spent preparing, inspecting and revising the reply until approval. Include time spent waiting for the assistant while the operator is blocked. Pause for unrelated interruptions or time awaiting a separate review. Leave blank if approval is incomplete. |
| `rework` | `yes` if the reviewer returns the first submitted draft for correction, `no` if it passes first review. Blank if the first review is pending. |
| `material_human_edit` | For assisted cases with a generated draft, `yes` if a person changes a property fact, adds essential missing information or changes the requested next step before first review. Use `no` if none occurred, and leave blank if no draft was generated or editing status is unknown. |
| `assistant_latency_seconds` | Elapsed time from submitting the first assistant request to receiving a usable draft, including retries. Blank when no usable draft arrives or the timing is missing. |
| `assistant_attempts` | Number of assistant requests, including retries. Leave blank for manual cases. |
| `manual_fallback` | `yes` if an assisted case is completed manually because drafting failed or produced unusable output, `no` otherwise. Leave blank for manual cases. |
| `azure_cost_aed` | Azure usage attributable to the case, including failed attempts and retries where billed. Record `0` only for a verified zero charge. Leave blank if it cannot be attributed. Document meters, conversion and shared costs excluded. |

## Calculate the results

From the repository root, generate a draft aggregate in approved private storage.

```bash
python3 scripts/summarize_property_enquiry_pilot.py /approved/pilot-cases.csv > /approved/pilot-summary.json
```

The calculator validates the template and reports measurement counts alongside medians, rates and cost. It retains incomplete cases in enrolled counts. A blank cost is excluded from the mean, while a verified zero-cost case is included. The report contains aggregate counts and measurements. Review them with the workflow owner before publishing, including any small cohorts or provisional results.

| Metric | Calculation |
| --- | --- |
| Time to approved draft | Report the median handling time in minutes per cohort with the number of approved cases with valid timings. |
| Observed time change | Subtract the assisted median from the manual median. Divide by the manual median for percent reduction when that median is greater than zero. |
| Rework rate | Cases returned on first review divided by cases with a recorded first-review decision, per cohort. Report both counts. |
| Material human edit rate | Assisted cases with a material edit divided by assisted cases with known edit status, with both counts. |
| Assistant latency | Median time to a usable draft with the number measured. Report fallbacks and cases with missing timing separately. |
| Azure cost per case | Sum attributable Azure cost and divide by the number of assisted cases with known cost. Report cost coverage and billing scope. |

The report should include study dates, case counts and exclusions, tool and model revisions, the costing basis, incomplete cases, fallbacks and missing values. Address the small sample, single setting, consecutive-week design and possible differences in case mix. Describe any observation as specific to this pilot. Treat adoption as a separate measure.

## README results table

Fill this table with approved measured results after both cohorts complete. Include the measurement denominator with each result and document missing values in the report.

| Measure | Manual | Assisted |
| --- | --- | --- |
| Eligible cases enrolled | Pending | Pending |
| Median handling time | Pending | Pending |
| First-review rework | Pending | Pending |
| Material human edits | — | Pending |
| Median assistant latency | — | Pending |
| Mean attributable Azure cost | — | Pending |

Add the date range, observed time change, limitations and approved aggregate evidence link below the table.
