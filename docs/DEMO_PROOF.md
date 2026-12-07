# Demo evidence and QA

## Internal test with a test account

The internal tester reported these results in the VEN-43 draft (`ff8094f`).

| Step | Reported result |
| --- | --- |
| Update stock | Worked as expected |
| Next Visit | Worked as expected |
| Share to WhatsApp | Worked as expected |

No issues were reported in these three steps during the internal test.

## Real owner pilot at Blok 2 (VEN-38)

**Pilot status is pending.** Add evidence after the owner session has been verified.

| Evidence | Status |
| --- | --- |
| Session date | Pending |
| Session screenshot and machine photo | Pending |
| Actual owner quote | Pending |
| Owner feedback and pilot outcome | Pending |

## Simulated demo

The sample `.DEX` files, example routes, and 20-machine Shah Alam benchmark use simulated data. Demo file previews are view-only.

## Synthetic Fleet and Insights integration QA

- A confirmed machine-file save reloads Fleet stock, Today's route, and the approval inbox. The upload confirmation reports the file and confirmed stock changes. Approval history and repair alerts come from fresh reads.
- Benchmark strategy labels are available in English and Bahasa Melayu. Unknown strategies use a general label, and model monitoring shows the release number when available. Simulation and metric-source labels stay visible.
- The focused Fleet and Insights run recorded in `6373aab` passed 21 tests. Local Chromium checks covered both languages at 375, 768, 1024, and 1440 px. They checked long names, horizontal overflow, section order, keyboard focus on route links, and reduced motion at 768 px.
- One synthetic file preview and one simulated save exercised the frontend refresh flow. The screenshots and checks used localhost fixtures. Live owner sign-in and real Supabase persistence were outside that verification.

## Review and traceability

Nurin authorised the frontend polish in [PR #61](https://github.com/nurinirdnz/vendraloop/pull/61) and the shared API type and bilingual copy changes in the post-review cleanup during the code freeze. No Jira ticket was supplied for the integration or cleanup. Use the PR and commit history for traceability.
