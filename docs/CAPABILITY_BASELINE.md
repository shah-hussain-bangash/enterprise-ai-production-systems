# Capability and ownership baseline

Reviewed 11 December 2026 against main `13ce3aafe405577c7a840260d72384129f1d3084` and the uncommitted verification changes in this checkout. Observations are scoped to this source and tests; independent applications and infrastructure are not represented as deployed by Zenith.

| Capability | Classification | Evidence and limit |
| --- | --- | --- |
| Connection URL validation, bounded health probes, sanitized error states and local/gateway boundary | Implemented and verified | Node contract tests and controlled loopback HTTP smoke pass locally. A health result is not user authorization or workflow success. |
| Single-owner portal sign-in, session and logout | Implemented and verified | Unit and built-server tests use synthetic credentials. Local owner mode does not establish organization membership. Logout clears the portal cookie; native application sessions are separate. |
| Optional local OIDC experiment | Implemented but awaiting verification | Configuration and transaction units pass. Real identity provider, membership, entitlement, disabled-account, revocation and shared-logout acceptance remain open. |
| Platform Studio access, evaluation, execution, connector and routing controls | Browser simulation | Simulator tests exercise sample logic; browser drafts and sample approvals are not authoritative server records or live controls. |
| Connected business journey and per-user application authorization | Proposed | The portal currently launches native applications independently. A health probe and link are not a user-authorized business journey. |
| CI verification | Implemented but awaiting verification | Workflow added in this checkout; GitHub-hosted execution and credential-scan permissions are not yet observed. |
| Workplace pilot | Dependent on external access or decisions | Draft PR #1 specifies synthetic calculator checks; participant authorization, measurements and publication approval remain pending. No business outcome is claimed. |

## Ownership

| System | Authority boundary |
| --- | --- |
| Zenith | Workspace presentation, configured launch links and health observations; it does not authorize actions in native applications. |
| NAWA | Its own document records, evidence versions, user permissions and retrieval decisions. |
| NEXUS | Its own agent governance, policies, approvals and governed actions; verify integration contracts against its current source before reusing them. |
| FinAgent | Its own financial cases, data, access decisions and investigation workflow. |
| SupplyPilot | Its own procurement records, supplier permissions, reviews and purchasing decisions. |
| IndustrialAI Sentinel | Its own equipment data, users, maintenance decisions and operating workflows. |

Native applications must enforce their own authentication and resource authorization. A shared gateway key, browser role selector, portal sign-in or successful health probe is not a verified native entitlement.

## Procurement handoff reconciliation

The older NAWA → SupplyPilot proposal in `docs/INTEGRATION_CONTRACT.md` is a proposal, not an implemented production contract in this repository. The user reports an existing NAWA–NEXUS procurement integration. Its exact current endpoint and authorization contracts were not verified in this checkout. Before building any new handoff, inspect both owners' current contracts and identify whether NEXUS already governs the relevant journey; reuse the authoritative integration where suitable. Do not assume that the two proposals are interchangeable or add an independent approval engine to Zenith. Live source ownership, trusted identity mapping and an approved status-summary contract remain open.

## Next acceptance target

Candidate: an authorized user launches a NAWA case and returns to a minimal read-only case-status summary. Inspection of the local NAWA source found authenticated `GET /cases` and `GET /cases/{case_id}` handlers; the latter uses NAWA's scoped case lookup. These are observations of a separate local source checkout, not verification of deployed contracts or an agreement to forward full case payloads. The native application remains the source of truth and must authorize every request.

The current Zenith OIDC callback validates a configured subject and then issues the same owner session; that session does not carry a verified multi-user membership or native application entitlement. It cannot safely authorize a shared status endpoint. Before connecting the candidate, establish the current NAWA–NEXUS contract, a trusted per-user identity and membership mapping, and a minimal NAWA-authorized status response including observation time and freshness. Test denial, revocation, expiry, freshness, safe errors and absence of confidential payloads with controlled fixtures before any actual-component acceptance is claimed. No case adapter is exposed in this milestone.
