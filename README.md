# ScamShield AI — Detect early. Act safely.

Mobile-first bilingual (**English / हिन्दी**) scam-check web application for Indian students, seniors, and first-time internet users. Built with **Python + FastAPI**, **HTML/CSS/vanilla JavaScript**, and **Gemini (`gemini-3.5-flash-lite`)** on Google Cloud (`asia-south1`).

## Project Structure

- `app/main.py` — FastAPI routes (`GET /`, `GET /healthz`, `POST /api/analyze`), bounded request body middleware, strict CSP & `no-store` headers, zero raw-payload logging.
- `app/schemas.py` — Strict Pydantic schemas forbidding extra fields, capping quotes (`<= 80` chars) and translations (`<= 180` chars).
- `app/templates.py` — Locally reviewed bilingual action templates and fallback summaries (zero model-generated URLs or phone numbers).
- `app/privacy.py` — Text trimming (`1–3000` chars), OTP/PIN/CVV/Luhn-card blocking, contact masking, and Pillow PNG/JPEG validation (`<= 2 MiB`, `<= 4 MP`), non-animated enforcement, EXIF orientation flatten, and metadata removal.
- `app/limits.py` — Constant-time `Authorization: Bearer` demo-code verification (Secret Manager or local override), `10/min` service-wide sliding rate limit, and fail-closed atomic monthly Firestore quota (`<= 500`).
- `app/analysis.py` — `google-genai` SDK (`>=3.8.0,<4`, `attempts=1` no-retry, 20s deadline, `<= 2000` input / `<= 500` output tokens, `ThinkingLevel.MINIMAL`), quote grounding against masked text, and strictly local `MockAnalyzer` (forbidden when `K_SERVICE` is set).
- `app/static/` — Local `index.html`, `styles.css`, `i18n.js`, `redact.js`, `app.js` (no external CDNs, analytics, or clipboard reads on load).
- `eval/cases.json`, `eval/run.py`, `eval/results.md` & `eval/fixtures/` — 20 synthetic cases (`02, 04, 09, 14, 18, 19` as PNG screenshots) and mock/live evaluation runner.
- `tests/` — Unit (`test_unit.py`), API (`test_api.py`), and Playwright browser (`test_browser.py`) test suites.
- `infra/setup.sh` — Idempotent Google Cloud bootstrap script (`asia-south1`).
- `Dockerfile`, `.dockerignore`, `.gitignore`, `requirements.txt`, `requirements-dev.txt`.

## Verified Dependency Versions (Local `.venv`)

- Python `3.12.10`
- `fastapi==0.168.3`, `uvicorn==0.58.0`, `pydantic==2.14.4`, `python-multipart==0.0.36`
- `pillow==12.3.0`, `google-genai==3.11.1`, `google-cloud-firestore==2.34.3`, `google-cloud-secret-manager==2.34.0`
- Dev/Test: `pytest==9.2.0`, `pytest-asyncio==1.5.0`, `httpx==0.29.0`, `playwright==1.66.0`

## Run Locally (Test-Only Mocks, Zero Billable Calls)

> **Important:** `SCAMSHIELD_USE_MOCK=1` and `SCAMSHIELD_LOCAL_QUOTA=1` are strictly for local development and are rejected at startup if `K_SERVICE` (Cloud Run) is present.

### Windows PowerShell
```powershell
& "C:\Users\theab\AppData\Local\Programs\Python\Python312\python.exe" -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements-dev.txt
$env:SCAMSHIELD_USE_MOCK = "1"
$env:SCAMSHIELD_LOCAL_QUOTA = "1"
$env:DEMO_ACCESS_CODE = "local-demo-code"
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8080
```

### Bash (Git Bash / Linux / macOS)
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
SCAMSHIELD_USE_MOCK=1 SCAMSHIELD_LOCAL_QUOTA=1 DEMO_ACCESS_CODE=local-demo-code \
  uvicorn app.main:app --host 127.0.0.1 --port 8080
```

Open `http://127.0.0.1:8080/` and enter `local-demo-code` in the **Demo code** unlock dialog when prompted.

## Run Locally Against Live GCP (Requires Authenticated ADC + Setup)

1. Sign in with `gcloud auth login` and `gcloud auth application-default login`.
2. Ensure `infra/setup.sh` has been executed for your `PROJECT_ID`.
3. Run without mock flags:
   - PowerShell:
     ```powershell
     $env:GOOGLE_CLOUD_PROJECT = "your-gcp-project-id"
     $env:GOOGLE_CLOUD_LOCATION = "asia-south1"
     $env:GOOGLE_GENAI_USE_ENTERPRISE = "true"
     Remove-Item Env:SCAMSHIELD_USE_MOCK -ErrorAction SilentlyContinue
     Remove-Item Env:SCAMSHIELD_LOCAL_QUOTA -ErrorAction SilentlyContinue
     .\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8080
     ```
   - Bash:
     ```bash
     GOOGLE_CLOUD_PROJECT="your-gcp-project-id" \
     GOOGLE_CLOUD_LOCATION="asia-south1" \
     GOOGLE_GENAI_USE_ENTERPRISE=true \
     uvicorn app.main:app --host 127.0.0.1 --port 8080
     ```

## Main User Flows

1. **Text Scam Flow:** Tap one of the 6 examples (`Try an example`) or paste text -> review masked preview (`0/3000`) -> tick consent -> enter demo code in memory -> inspect risk badge, highlighted `<mark>` quotes, unverified banner, and toggle **English / हिन्दी** instantly without a second API call.
2. **Screenshot Redaction Flow:** Switch to **Screenshot** tab -> select/drop PNG/JPEG -> draw black boxes with mouse/touch or keyboard buttons -> review flattened metadata-free preview -> tick consent -> inspect `AI-read text` evidence alongside the masked screenshot.
3. **Warn My Family:** Click **Warn my family** -> preview clean bilingual draft (zero original text, amounts, links, phones, or screenshots) -> copy or share.
4. **I Already Paid (Offline Help):** Works from header or result in every state without login or API -> official bank contact, **1930** (`tel:1930`), `https://cybercrime.gov.in/`, and evidence preservation advice.

## Infrastructure Setup (Phase 2)

`infra/setup.sh` provisions (idempotently, in `asia-south1`):
- Project & `run/region=asia-south1`, linked billing verification + currency-aware USD 5 alert budget (`50%`, `90%`, `100%`)
- APIs + least-privilege `scamshield-runner` and `scamshield-builder` service accounts
- 7-day-lifecycle GCS build staging bucket, Firestore Native `(default)`, `demo-access-code` Secret Manager secret, and `scamshield` Artifact Registry repository.

## 60-Second Live Demo Outline

- **0–10s:** *"Would you pay a fee if your job offer expired in ten minutes?"*
- **10–25s:** Tap the job-fee example chip, review the masked preview, check consent, and run a scan.
- **25–40s:** Point to the highlighted fee & deadline quotes, then toggle **English / हिन्दी**.
- **40–50s:** Open **Warn my family** and show the clean warning without forwarding the scam.
- **50–60s:** Open **I already paid** (`1930`, `https://cybercrime.gov.in/`). Close with *"You can warn your family without forwarding the scam."*
