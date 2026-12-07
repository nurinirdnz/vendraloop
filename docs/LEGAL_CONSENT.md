# Legal consent and privacy review

The public pages are available at `/terms-of-use` and `/privacy-policy`. The footer links to both and uses the team contact address. The application displays the policy version on each page. This implementation is a draft for team and legal review.

## How choices are recorded

- Registration sends the version pair and the account holder's affirmative acknowledgement to Supabase Auth. The database checks the current pair and inserts an owner receipt with a database timestamp in the same transaction as the new account. It does this before email confirmation if Supabase requires it. Later changes to Auth user metadata do not modify that receipt.
- Existing accounts start without a receipt. The app loads the current acceptance status before it mounts owner pages or alert subscriptions. A blocking dialog allows review of either public document or local sign-out. The authenticated acceptance function binds the receipt to the caller, checks the versions and preserves the first timestamp on retry.
- Password recovery and public customer reports remain available. The server identifies the existing shared read-only sample account because its login is shared and cannot attribute a personal acknowledgement to an individual visitor. It cannot record an owner's training choice.
- The separate training preference is off until an owner opts in. The current choice is recorded in Supabase together with its version and change time. Withdrawing it does not remove the terms receipt, affect forecasts or change account access.

The private tables have RLS enabled and no client table grants. Authenticated users have access to three scoped RPC functions. The existing-user gate controls the application shell. It does not add a legal-acceptance check to every existing PostgREST or FastAPI operation. Their existing authorization rules still apply.

## Forecasts and training

- The web app builds recommendation requests from stock and recent slot sales. The FastAPI decision engine uses those inputs to estimate expected demand, timing and quantities for that machine. Prediction logs are used to monitor inference.
- The offline LightGBM pipeline reads a CSV supplied to `ml/train.py`. The current model card identifies a public historical vending sales dataset. There is no live job in the reviewed repository that exports owners' operational records to that training pipeline.
- Before starting any future owner-data training, review which fields and time periods are in scope and check the current opt-in at extraction time. Keep customer contact details, repair contacts and notes out of that dataset. Confirm the withdrawal, deletion and data-minimization process before the first use. The settings control records a preference. It does not start a training job.

## Review before deployment

1. Confirm the responsible data controller's identity, address and contact process with the team. Review both language versions and final terms with a qualified Malaysian adviser.
2. Confirm production service regions, subprocessors, transfers, retention and deletion practices, rights-request handling, breach response and whether registration or a data protection officer is required.
3. Keep the displayed terms, privacy and training versions aligned with `legal.release`. For later changes, use a new migration and preserve the old records. Coordinate the Auth migration and frontend rollout so the public signup form sends matching versions.
4. Verify signup with email confirmation, existing sign-in, recovery, sign-out, public reports and sample-account behaviour in a disposable Supabase project before production rollout. The signup trigger also applies to administrator-created Auth users. Never fabricate an acceptance when provisioning an account.

References: [Act 709 reprint](https://www.pdp.gov.my/en/akta/personal-data-protection-act-2010-reprint/) · [2024 amendment](https://www.pdp.gov.my/en/akta/personal-data-protection-amendment-act-2024/) · [JPDP privacy notice guide](https://www.pdp.gov.my/en/akta/a-quick-guide-to-privacy-notice/) · [Data subject rights](https://www.pdp.gov.my/en/data-subject-rights/) · [Cross-border transfer guidance](https://www.pdp.gov.my/en/akta/personal-data-protection-guidelines-on-cross-border-transfer-of-personal-data-cbpdt/)

## Local verification

Run the SQL assertions in `supabase/tests/legal_acceptance.sql` only on a disposable database after applying the migrations. They roll back their fixtures. The frontend covers registration, failure and retry, stale versions, sample access, optional training and public bilingual links. Browser checks use synthetic account records and do not contact production.
