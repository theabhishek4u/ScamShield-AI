# Architecture & Engineering Decisions — ScamShield AI

## 1. Build Type: Web App with Gemini Features (Not ADK Agent)
- **Choice:** Python + FastAPI backend serving local vanilla HTML/CSS/JS, calling Gemini once per scan with structured JSON output.
- **Alternatives Considered:**
  - *Plain CRUD / Rule-based:* Cannot reliably interpret Hindi/Hinglish/English code-mixed scams or screenshot pixels.
  - *Agentic App (ADK):* Unnecessary multi-step tool loop; product spec forbids tool calls, URL fetching, or autonomous actions.
- **Trade-off:** Simpler, faster (`<20s`), lower token cost, easier to audit for prompt-injection safety.

## 2. Model & Region: `gemini-3.5-flash-lite` in `asia-south1`
- **Choice:** `gemini-3.5-flash-lite` via unified `google-genai` SDK + ADC at `https://asia-south1-aiplatform.googleapis.com` with `thinking_level="minimal"`.
- **Justification:** Verified supported in `asia-south1` (Mumbai, India) for Indian data residency, multimodal PNG/JPEG support, JSON schema enforcement, and low regional pricing (`$0.33 / 1M` input tokens, `$2.75 / 1M` output tokens).
- **Trade-off:** Regional pricing is ~10% higher than `global` (`$0.30 / $2.50`), so `global` processing will only be considered if `asia-south1` quota fails and user explicitly approves leaving India.

## 3. Hosting & Access Control: Single Cloud Run (`min=0, max=1`) + Demo Code
- **Choice:** Single non-root Cloud Run service in `asia-south1` with `min-instances=0`, `max-instances=1`, dedicated runtime service account (`scamshield-runner`), and Secret Manager-backed `Authorization: Bearer <code>` checked with constant-time `hmac.compare_digest` before any database or Gemini call.
- **Trade-off & Budget Gap Warning:** Google Cloud Billing Budgets (`50%`, `90%`, `100%`) send notifications only and do **not** provide an instant hard cutoff on billing. While paid Gemini inference is bounded (`<=500` monthly calls via atomic Firestore transaction + `10/min` rate limit + token caps, max `~$1.02/month`), a public `--no-invoker-iam-check` Cloud Run URL still exposes static routes (`GET /`, `/healthz`) and `401` rejections to public traffic. Mitigation: strict `max-instances=1`, validate auth in memory before touching Firestore, and run `infra/teardown.sh` immediately after judging (or switch to IAM-authenticated access if a public URL is not required).

## 4. Client-Side Privacy & Bilingual Rendering
- **Choice:** Render screenshots onto a new opaque HTML5 canvas, burn black-box masks into pixels, re-encode to PNG/JPEG (stripping EXIF/metadata), and return both English and Hindi explanations in a single JSON response with locally reviewed action/warning templates.
- **Trade-off:** Zero second Gemini call when switching languages; deterministic, safe offline advice and family warnings that never leak original messages or model-invented phone numbers/URLs.

## 5. Phase 2 Tooling & Infra Isolation (`infra/setup.sh`)
- **Decision:** Installed `Python 3.12.10` and `Google Cloud SDK 596.0.1`, validated every `gcloud` leaf command against `gcloud help`, and wrote idempotent `infra/setup.sh` with two dedicated service accounts (`scamshield-runner` and `scamshield-builder`), resource-scoped IAM on Secret Manager / Artifact Registry / GCS build bucket, `user-managed` `asia-south1` Secret Manager replication, and a 7-day auto-delete GCS build bucket (no user uploads ever touch GCS).
- **Trade-off:** Using `scamshield-builder` with `roles/run.admin` (rather than the default Compute Engine SA) isolates CI/CD while supporting `--no-invoker-iam-check` on Cloud Run deployment. Note that Cloud Billing Budgets use `5USD` when the billing account currency is `USD` (or `425INR` when `INR`, overridable via `BUDGET_AMOUNT`) because Google Cloud Billing Budgets reject currency mismatches. Live execution stays paused until `gcloud auth login`, `<PROJECT_ID>`, and billing are confirmed by the user.

## 6. Phase 3 Implementation Hardening Choices
- **SDK Retry Override (`attempts=1`):** Inspected `google-genai==3.11.1` and confirmed `HttpRetryOptions.attempts` defaults to `5` when omitted. Explicitly configured `HttpOptions(timeout=20000, retry_options=HttpRetryOptions(attempts=1))` to guarantee zero automatic paid retries.
- **Auth & Body-Size Guard Before Multipart Parsing:** Placed `BoundedBodyMiddleware` (`<= 2.5 MiB`) at the ASGI layer and moved `Authorization` verification + `10/min` rate limiting ahead of `await request.form()` in `/api/analyze`, preventing unauthenticated callers from triggering multipart parsing, Firestore quota operations, or Gemini calls.
- **Strict CSP Without `unsafe-inline`:** Eliminated inline `<style>` attributes and inline `style=` strings so `Content-Security-Policy` enforces `script-src 'self'; style-src 'self'; object-src 'none'`.
- **Hindi Devanagari Fixture Rendering:** Confirmed `Pillow==12.3.0` on Windows lacks `libraqm` (`features.check('raqm') == False`), so synthetic chat screenshots (`02, 04, 09, 14`) are rendered via local headless Chrome (`Nirmala UI`) to preserve accurate Devanagari conjuncts and vowel signs.

## 7. Phase 5–6 Cloud Run Deployment & Lab Sandbox Notes
- **Reserved `/healthz` Path on Cloud Run GFE:** Cloud Run's Google Frontend (`*.run.app`) intercepts `/healthz` and returns a GFE `404` before reaching the container. Added `/health` alongside `/healthz` in `app/main.py` so both local and Cloud Run health checks work cleanly.
- **Lab Sandbox IAM Exception (`geminisprint26del-4637`):** The sprint lab account (`devstar4637@gcplab.me`) lacks `resourcemanager.projects.setIamPolicy`, preventing project-level role bindings on `scamshield-runner`. With user approval, revision `scamshield-ai-00003-wwt` was deployed using the pre-bound lab service account `926039269013-compute@developer.gserviceaccount.com` (plus resource-scoped `secretmanager.secretAccessor` on `demo-access-code`) so the sprint URL works end-to-end. In a standard project with `projectIamAdmin`, switch `--service-account` back to `scamshield-runner@<PROJECT_ID>.iam.gserviceaccount.com`.
- **SDK Retry Override (`attempts=1`):** Inspected `google-genai==3.11.1` and confirmed `HttpRetryOptions.attempts` defaults to `5` when omitted. Explicitly configured `HttpOptions(timeout=20000, retry_options=HttpRetryOptions(attempts=1))` to guarantee zero automatic paid retries.
- **Auth & Body-Size Guard Before Multipart Parsing:** Placed `BoundedBodyMiddleware` (`<= 2.5 MiB`) at the ASGI layer and moved `Authorization` verification + `10/min` rate limiting ahead of `await request.form()` in `/api/analyze`, preventing unauthenticated callers from triggering multipart parsing, Firestore quota operations, or Gemini calls.
- **Strict CSP Without `unsafe-inline`:** Eliminated inline `<style>` attributes and inline `style=` strings so `Content-Security-Policy` enforces `script-src 'self'; style-src 'self'; object-src 'none'`.
- **Hindi Devanagari Fixture Rendering:** Confirmed `Pillow==12.3.0` on Windows lacks `libraqm` (`features.check('raqm') == False`), so synthetic chat screenshots (`02, 04, 09, 14`) are rendered via local headless Chrome (`Nirmala UI`) to preserve accurate Devanagari conjuncts and vowel signs.
