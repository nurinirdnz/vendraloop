# Legal consent and privacy review

The bilingual Terms of Use and Privacy Policy are public at `/terms-of-use` and `/privacy-policy`. The data controller is **Team 6bytestech, a university hackathon project** (**Pasukan 6bytestech, sebuah projek hackathon universiti**). Privacy enquiries go to the monitored inbox at [6bytestech@gmail.com](mailto:6bytestech@gmail.com). Both language versions display version 2.0 as a draft with the effective date pending production release. The bilingual controller name, contact email and effective date are maintained together in [the legal document module](../apps/web/src/features/legal/documents.ts).

## Branch and Jira traceability

The existing `feat/legal-consent-and-privacy` branch and its descriptive commit subjects lack the `VEN-XX` prefix required by [AGENTS.md](../AGENTS.md). No Jira issue is assigned. Track this work by the PR and commit hashes, and link a Jira issue if one is assigned.

## Malaysian legal references

| Reference consulted | Application to this review |
| --- | --- |
| [Act 709 reprint](https://www.pdp.gov.my/en/akta/personal-data-protection-act-2010-reprint/), [A1727](https://www.pdp.gov.my/en/akta/personal-data-protection-amendment-act-2024/) and [commencement gazette P.U. (B) 522](https://www.pdp.gov.my/en/akta/personal-data-protection-amendment-act-2024-appointment-of-date-of-coming-into-operation/) | The amendment took effect in stages on 1 January, 1 April and 1 June 2025. Review applicability to the project and its planned commercial operation, including the amended controller and processor obligations. |
| [2013 regulations](https://www.pdp.gov.my/en/akta/personal-data-protection-regulations-2013/) and [JPDP privacy notice guidance](https://www.pdp.gov.my/en/akta/guidance-on-the-preparation-of-personal-data-protection-notices/) | Section 7 requires a written notice in the national and English languages where applicable. The draft covers data, sources, purposes, recipients, access and correction, choices, required fields and the consequences of withholding them. The public QR form links to the full notice before submission. |
| [Personal Data Protection Standard 2015](https://www.pdp.gov.my/en/akta/personal-data-protection-standard-2015/) and [data subject rights](https://www.pdp.gov.my/en/data-subject-rights/) | Review security, retention, disposal and accuracy arrangements. Provide a process for access and correction requests, applicable portability or limits on processing, and consent withdrawal. Confirm handling deadlines and identity checks. |
| [JPDP cross-border guidance](https://www.pdp.gov.my/en/akta/personal-data-protection-guidelines-on-cross-border-transfer-of-personal-data-cbpdt/) | Verify the actual hosting locations and onward transfers. Document the applicable section 129 transfer conditions and safeguards for each recipient. |
| [JPDP breach notification guidance](https://www.pdp.gov.my/en/akta/personal-data-protection-guidelines-on-data-breach-notification-dbn/) | Designate an incident owner and escalation path. Assess the harm and scale of a breach against the notification criteria, account for the 72-hour Commissioner notification window when applicable, and prepare to notify affected people as required. |
| [JPDP FAQ](https://www.pdp.gov.my/en/faq/) and [controller registration circular](https://www.pdp.gov.my/en/akta/personal-data-protection-commissioners-circular-no-1-2026-registration-of-data-controllers/) | Assess applicable controller registration and DPO requirements. The DPO criteria include processing more than 20,000 subjects, sensitive or financial data of more than 10,000 subjects, or regular and systematic monitoring. Small scale alone does not settle the third criterion. |
| [JPDP automated decision-making and profiling guidance](https://www.pdp.gov.my/en/akta/automated-decision-making-and-profiling-guideline-admp/) | Review scope if personal profiling or decisions about people are added. Current forecasts estimate demand for machine slots and support owner decisions. |

## Commercial references

- [Nayax privacy policy](https://www.nayax.com/legal/nayax-general-privacy-policy/) and [developer terms](https://www.nayax.com/developer-terms-and-conditions/) informed the separation of operator responsibilities, submitted data, service access and confidentiality.
- [Cantaloupe privacy policy](https://www.cantaloupe.com/legal/cantaloupe-privacy-policy/) and [VendCom privacy notice](https://vendcom.co/privacy) informed the descriptions of vending operations data, the different people supplying it and how they can contact the operator.
- [Shopify Malaysia privacy policy](https://www.shopify.com/my/legal/privacy) and [Bahasa Melayu terms](https://www.shopify.com/my-ms/legal/terms) informed document structure, data rights, transfer and optional-use disclosures, account obligations and service limitations.
- [Supabase data processing addendum](https://supabase.com/legal/customer-resources/data-processing-addendum) informed the distinction between infrastructure processing and the provider's own activities. Confirm actual contracts, regions and subprocessors before release.

The documents describe VendraLoop's own functions. Payment processing, cashless terminals, vendor certifications and foreign jurisdiction requirements from these references are outside the draft's scope.

## Repository data audit

| Data or activity | Observed processing |
| --- | --- |
| Account and authentication | [Auth form](../apps/web/src/features/auth/AuthForm.tsx) submits email and password to Supabase Auth. The browser client persists and refreshes its session. The Auth flow handles confirmation and recovery. Legal receipts record the user ID, versions and server time. |
| Owner operations | [Initial schema](../supabase/migrations/202612010001_initial_schema.sql) and [stock update RPC](../supabase/migrations/202612050004_save_stock_update_function.sql) cover machines and optional coordinates, slots, cost and price inputs, sales, restocks, problems, dispatch plans, approvals, audit history and prediction logs. The data can identify an owner or a site and can reveal sensitive business information. |
| Machine audit imports | [DEX upload](../apps/web/src/features/dex/DexUploader.tsx) sends file contents to the server for parsing. [Operations repository](../backend/app/db/ops_repo.py) records an import summary when requested and attempts to update slots and insert findings. The stored import summary is distinct from the uploaded file contents. Provider log retention is unverified. |
| Customer QR reports | [Customer report migration](../supabase/migrations/202612050005_customer_reports.sql) exposes a scoped token lookup and rate-limited submission. The owner receives the issue category and optional note. A phone number requires explicit follow-up permission and is cleared from the report on closure. The customer uses the flow without an account. |
| In-app and phone alerts | [Notification migration](../supabase/migrations/202612050006_notifications.sql) stores alerts, user preferences and browser push endpoints and keys. Delivery uses the browser's push service when enabled. |
| Browser and mapping | The [Supabase client](../apps/web/src/lib/supabase.ts) persists the sign-in session in browser storage. Stock drafts, budget and shopping ticks also use browser storage. The [geocoder](../apps/web/src/lib/geocode.ts) sends area searches to Nominatim, and the map requests OpenStreetMap tiles. Browser location is optional and permission-based. Google serves fonts declared in `apps/web/index.html`. |
| Hosting and user-initiated links | Vercel hosts the frontend, Render runs FastAPI and Supabase supplies Auth and PostgreSQL. Waze receives the selected coordinates when opened. WhatsApp receives the prepared shopping list or follow-up message and destination number when applicable. Owners choose whether to open these services and send messages. |
| Retention, closure and enquiries | Owner records are scoped by authentication, row policies and server checks. Certain records cascade when an account is deleted, and QR closure removes its optional phone number. No checked-in general retention schedule or self-service account-deletion flow was found. Use the team email for requests during review and confirm the operator's fulfilment, backup and deletion procedures. |

## Forecasts and optional model improvement

- [The model card](../ml/MODEL_CARD.md) and [training script](../ml/train.py) describe offline training from a supplied CSV of public historical Central New Jersey vending sales. Historical sales evaluation and simulated stock replay measure different outcomes. Both are distinct from current VendraLoop owner data.
- Forecast requests use a machine's recent sales, stock, capacity and cost inputs to calculate recommendations for that account. Prediction logs support operational monitoring. Aggregate monitoring summaries can contain statistics derived from operational inputs. Aggregation alone does not establish anonymity.
- No live retraining or owner-data extraction job was found. The separate training choice is off by default, versioned and revocable without loss of ordinary access. Explicit changes generate server-timestamped events.
- A service-only eligibility function checks the current policy versions, affirmative preference and demo exclusion. Any future approved extraction must use that decision at extraction time for each owner, constrain source fields to the approved purpose and exclude QR contact details and sensitive free text. Review withdrawal and deletion for already-produced datasets before starting that work.

## Acceptance and deployment review

1. Registration sends the checked acknowledgement and current versions to Supabase Auth. The account insert trigger validates those versions and creates the receipt in the same transaction. If email confirmation is enabled, the receipt exists before confirmation when the account insert succeeds. Updating Auth metadata cannot rewrite it.
2. The signed-in UI loads the receipt before mounting account screens. A native dialog offers public document links, a privacy request link and sign-out. Acceptance writes an idempotent receipt for the authenticated caller. Restrictive database policies apply to direct owner data access and coexist with owner isolation. The guarded push RPC and the FastAPI authorization check cover privileged call paths that would otherwise bypass row policies. The API fails closed if legal status cannot be verified. Public QR reporting, recovery and sample-account access keep their existing scope.

## Hosted staging verification

Rehearse the release and recovery in a disposable hosted Supabase project with matching web and API builds and synthetic accounts. Check the production date formatting in both languages, Supabase Auth signup and email confirmation, password recovery, an existing owner without a receipt, a returning owner with a current receipt, PostgREST owner isolation and the shared read-only demo. Verify that dashboard **Add user** is rejected after the signup trigger is installed. Use [the application's registration flow for test accounts](../supabase/README.md#creating-test-owner-accounts).

Confirm subprocessors and regions, transfer safeguards, retention and deletion practices, request handling, incident response and any applicable registration or DPO obligations before production release.

## Production release

**Keep the PR unmerged during judging.** Schedule the release after judging and coordinate the database, Render and Vercel changes in one release window.

1. Confirm the actual production release date. Set `LEGAL_EFFECTIVE_DATE` in [`documents.ts`](../apps/web/src/features/legal/documents.ts) to that date using `YYYY-MM-DD`. A null value shows the pending-release draft. A date shows the effective date in each language on both documents. Check both before releasing.
2. Verify the production migration history, then apply all four required migrations in numerical order.
   1. [`202612070001_legal_acceptance.sql`](../supabase/migrations/202612070001_legal_acceptance.sql) adds the receipt table, signup validation and legal-status functions.
   2. [`202612070002_legal_owner_access.sql`](../supabase/migrations/202612070002_legal_owner_access.sql) adds the database acceptance gate and covers the privileged push path.
   3. [`202612070003_training_preference_history.sql`](../supabase/migrations/202612070003_training_preference_history.sql) records changes to the optional training preference.
   4. [`202612070004_activate_revised_legal_documents.sql`](../supabase/migrations/202612070004_activate_revised_legal_documents.sql) is required because the frontend sends Terms 2.0 and Privacy 2.0. It activates both versions and preserves earlier receipts.
3. Merge the approved PR immediately after all four migrations succeed.
4. Confirm the compatible Render backend and Vercel frontend deploy successfully from the merged release.
5. Verify existing-owner sign-in and legal acceptance. Reopen the account and confirm the receipt persists.
6. Verify that the shared demo opens and remains read-only.
7. Register a new test account, complete email confirmation and verify the current receipt.

The updated database may temporarily be incompatible with the old application during the release window. The old registration form lacks the required acknowledgement, and the old owner view cannot clear the new database gate. Keep ordinary signups and owner traffic paused until the matching builds pass the smoke tests.

### Recovery

- **Migration failure.** Stop before merging. Check which migrations committed and inspect the error. Correct and resume from the failed migration after testing the repair in staging. If recovery requires rollback, use the rehearsed database and application rollback plan and preserve existing receipts.
- **Deployment or smoke-test failure.** Keep the release window open and ordinary owner traffic paused. Check Render and Vercel deployment logs, verify the deployed commit and legal version pair, then redeploy the matching builds. If rollback is needed, restore a compatible database and application pair using the staging-tested plan. Retain receipt history and keep consent enforcement in place when reopening traffic.

## Local verification

The frontend regressions cover bilingual sign-in copy, controller and contact details, pending and configured release dates, registration acknowledgement and errors, and a direct Machines link waiting for a confirmed receipt. They also cover the existing-user dialog and shared read-only demo.

Backend tests exercise authenticated requests with mocked Supabase transport. The [SQL assertions](../supabase/tests/legal_acceptance.sql) passed with all 20 migrations in disposable PostgreSQL via PGlite. The harness supplies Supabase's database roles and Auth identity function. It confirmed that a version 2.0 signup is rejected before migration 0004 and succeeds after activation. The assertions also cover an Auth insert without acknowledgement metadata and roll back their fixtures and version changes. Chromium verified the four viewport widths from 375 to 1440 px against a synthetic local Auth and legal status service. Hosted Supabase, email delivery and production records were outside this verification.
