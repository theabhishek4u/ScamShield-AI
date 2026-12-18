#!/usr/bin/env bash
set -euo pipefail

# ScamShield AI — Idempotent Google Cloud bootstrap script (Phase 2)
# Usage: PROJECT_ID=your-gcp-project-id ./infra/setup.sh
# Optional overrides: REGION=asia-south1 BUDGET_AMOUNT=5USD DEMO_ACCESS_CODE=...

PROJECT_ID="${1:-${PROJECT_ID:-}}"
REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-scamshield-ai}"
RUNNER_SA_NAME="${RUNNER_SA_NAME:-scamshield-runner}"
BUILDER_SA_NAME="${BUILDER_SA_NAME:-scamshield-builder}"
AR_REPO="${AR_REPO:-scamshield}"
SECRET_NAME="${SECRET_NAME:-demo-access-code}"
BUDGET_NAME="${BUDGET_NAME:-ScamShield AI USD 5 Cap Alert}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "ERROR: PROJECT_ID is required. Export PROJECT_ID or pass it as the first argument." >&2
  exit 1
fi

RUNNER_SA_EMAIL="${RUNNER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
BUILDER_SA_EMAIL="${BUILDER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
BUILD_BUCKET="${PROJECT_ID}-scamshield-build"

# Ensure temporary lifecycle config is always cleaned up on exit
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

# 1. Verify gcloud authentication and set active project and Cloud Run region
gcloud auth list --filter="status:ACTIVE" --format="value(account)" | grep -q . || {
  echo "ERROR: No active gcloud account. Run 'gcloud auth login' first." >&2
  exit 1
}
# Set the active Google Cloud project in gcloud config
gcloud config set project "${PROJECT_ID}" --quiet
# Set the default Cloud Run region to Mumbai (asia-south1)
gcloud config set run/region "${REGION}" --quiet

# 2. Verify that the project exists and has an active billing account linked
# Inspect project metadata to fail fast if the project ID is invalid or inaccessible
gcloud projects describe "${PROJECT_ID}" --format="value(projectId)" >/dev/null
# Read the linked billing account resource name for this project
BILLING_RESOURCE="$(gcloud billing projects describe "${PROJECT_ID}" --format="value(billingAccountName)")"
if [[ -z "${BILLING_RESOURCE}" ]]; then
  echo "ERROR: No billing account is linked to project '${PROJECT_ID}'. Link billing before continuing." >&2
  exit 1
fi
BILLING_ACCOUNT="${BILLING_RESOURCE#billingAccounts/}"
# Read the billing account currency code to construct a valid budget amount (may be restricted on lab accounts)
BILLING_CURRENCY="$(gcloud billing accounts describe "${BILLING_ACCOUNT}" --format="value(currencyCode)" 2>/dev/null || true)"
if [[ -z "${BUDGET_AMOUNT:-}" ]]; then
  if [[ "${BILLING_CURRENCY}" == "USD" ]]; then
    BUDGET_AMOUNT="5USD"
  elif [[ "${BILLING_CURRENCY}" == "INR" ]]; then
    BUDGET_AMOUNT="425INR"
    echo "INFO: Billing currency is INR; using ${BUDGET_AMOUNT} (~USD 5). Override BUDGET_AMOUNT if desired."
  else
    BUDGET_AMOUNT="5USD"
    echo "INFO: Could not read billing account currency (lab/restricted billing account); defaulting budget target to ${BUDGET_AMOUNT}."
  fi
fi

# 3. Enable required Google Cloud APIs (idempotent)
# Enable Cloud Run, Vertex AI/Gemini, Firestore, Secret Manager, Artifact Registry, Cloud Build, Billing Budgets, Logging, Monitoring, IAM, and Storage APIs
gcloud services enable \
  run.googleapis.com \
  aiplatform.googleapis.com \
  firestore.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  cloudbilling.googleapis.com \
  billingbudgets.googleapis.com \
  logging.googleapis.com \
  monitoring.googleapis.com \
  iam.googleapis.com \
  cloudresourcemanager.googleapis.com \
  storage.googleapis.com \
  --project="${PROJECT_ID}" \
  --quiet

# 4. Create dedicated least-privilege service accounts (never default Compute Engine SA)
# Create the Cloud Run runtime service account if it does not already exist
if ! gcloud iam service-accounts describe "${RUNNER_SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${RUNNER_SA_NAME}" \
    --project="${PROJECT_ID}" \
    --display-name="ScamShield Cloud Run Runtime" \
    --description="Least-privilege runtime identity for ScamShield AI" \
    --quiet
fi

# Create the Cloud Build deployer service account if it does not already exist
if ! gcloud iam service-accounts describe "${BUILDER_SA_EMAIL}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${BUILDER_SA_NAME}" \
    --project="${PROJECT_ID}" \
    --display-name="ScamShield Cloud Build Deployer" \
    --description="Least-privilege Cloud Build and Cloud Run deployment identity" \
    --quiet
fi

# 5. Bind least-privilege IAM roles at the project level (idempotent)
# Lab/sandbox accounts without resourcemanager.projects.setIamPolicy will log a warning so an admin can apply these bindings.
bind_project_role() {
  local member="$1"
  local role="$2"
  if ! gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="${member}" \
    --role="${role}" \
    --quiet >/dev/null 2>&1; then
    echo "WARN: Could not bind ${role} to ${member} (missing projects.setIamPolicy). Ask a project admin to grant it."
  fi
}

# Allow the Cloud Run runtime SA to call Vertex AI Gemini models
bind_project_role "serviceAccount:${RUNNER_SA_EMAIL}" "roles/aiplatform.user"
# Allow the Cloud Run runtime SA to run atomic quota transactions in Firestore
bind_project_role "serviceAccount:${RUNNER_SA_EMAIL}" "roles/datastore.user"
# Allow the Cloud Run runtime SA to write structured aggregate logs to Cloud Logging
bind_project_role "serviceAccount:${RUNNER_SA_EMAIL}" "roles/logging.logWriter"
# Allow the Cloud Build deployer SA to execute builds and write build logs
bind_project_role "serviceAccount:${BUILDER_SA_EMAIL}" "roles/cloudbuild.builds.builder"
# Allow the Cloud Build deployer SA to deploy Cloud Run services (including --no-invoker-iam-check)
bind_project_role "serviceAccount:${BUILDER_SA_EMAIL}" "roles/run.admin"

# Allow the Cloud Build deployer SA to impersonate only the runtime SA when deploying Cloud Run
if ! gcloud iam service-accounts add-iam-policy-binding "${RUNNER_SA_EMAIL}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${BUILDER_SA_EMAIL}" \
  --role="roles/iam.serviceAccountUser" \
  --quiet >/dev/null 2>&1; then
  echo "WARN: Could not bind roles/iam.serviceAccountUser on ${RUNNER_SA_EMAIL}."
fi

# 6. Create a regional Cloud Storage bucket in asia-south1 for Cloud Build staging/logs (no user data)
cat >"${TMP_DIR}/lifecycle.json" <<'EOF'
{
  "rule": [
    {
      "action": { "type": "Delete" },
      "condition": { "age": 7 }
    }
  ]
}
EOF

# Create the Cloud Build staging/logs bucket in asia-south1 with public access prevention and 7-day auto-delete
if ! gcloud storage buckets describe "gs://${BUILD_BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://${BUILD_BUCKET}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention \
    --lifecycle-file="${TMP_DIR}/lifecycle.json" \
    --quiet
fi

# Grant the Cloud Build deployer SA object admin on the build bucket only
gcloud storage buckets add-iam-policy-binding "gs://${BUILD_BUCKET}" \
  --member="serviceAccount:${BUILDER_SA_EMAIL}" \
  --role="roles/storage.objectAdmin" \
  --quiet

# 7. Create the Firestore Native database in asia-south1 for atomic monthly quota tracking
# Create the default Firestore Native database in Mumbai (asia-south1) if not already provisioned
if ! gcloud firestore databases describe --database="(default)" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud firestore databases create \
    --database="(default)" \
    --location="${REGION}" \
    --type=firestore-native \
    --project="${PROJECT_ID}" \
    --quiet
fi

# 8. Create the Secret Manager secret in asia-south1 for the judge demo access code
# Create the demo-access-code secret with user-managed replication strictly inside asia-south1
if ! gcloud secrets describe "${SECRET_NAME}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud secrets create "${SECRET_NAME}" \
    --project="${PROJECT_ID}" \
    --replication-policy=user-managed \
    --locations="${REGION}" \
    --quiet
fi

# Grant the Cloud Run runtime SA read access ONLY to demo-access-code (resource-scoped)
gcloud secrets add-iam-policy-binding "${SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${RUNNER_SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor" \
  --quiet

# Add an initial secret version only when no enabled version exists (prevents overwriting an existing code)
ACTIVE_SECRET_VERSION="$(gcloud secrets versions list "${SECRET_NAME}" --project="${PROJECT_ID}" --filter="state:ENABLED" --limit=1 --format="value(name)")"
if [[ -z "${ACTIVE_SECRET_VERSION}" ]]; then
  if [[ -n "${DEMO_ACCESS_CODE:-}" ]]; then
    # Store operator-provided demo access code without trailing newline
    printf '%s' "${DEMO_ACCESS_CODE}" | gcloud secrets versions add "${SECRET_NAME}" \
      --project="${PROJECT_ID}" \
      --data-file=- \
      --quiet >/dev/null
  else
    # Generate a random 24-byte URL-safe demo access code without printing it to logs
    GENERATED_CODE="$(python3 -c 'import secrets; print(secrets.token_urlsafe(18), end="")' 2>/dev/null || openssl rand -hex 16 | tr -d '\n')"
    printf '%s' "${GENERATED_CODE}" | gcloud secrets versions add "${SECRET_NAME}" \
      --project="${PROJECT_ID}" \
      --data-file=- \
      --quiet >/dev/null
    echo "INFO: Created initial '${SECRET_NAME}' version. Retrieve it securely with: gcloud secrets versions access latest --secret=${SECRET_NAME} --project=${PROJECT_ID}"
  fi
fi

# 9. Create the Artifact Registry Docker repository in asia-south1
# Create the Docker repository for ScamShield AI container images if missing
if ! gcloud artifacts repositories describe "${AR_REPO}" --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${AR_REPO}" \
    --location="${REGION}" \
    --repository-format=docker \
    --project="${PROJECT_ID}" \
    --description="ScamShield AI container images" \
    --quiet
fi

# Grant the Cloud Build deployer SA writer access on this Artifact Registry repo only
gcloud artifacts repositories add-iam-policy-binding "${AR_REPO}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${BUILDER_SA_EMAIL}" \
  --role="roles/artifactregistry.writer" \
  --quiet

# Grant the Cloud Run runtime SA reader access on this Artifact Registry repo only
gcloud artifacts repositories add-iam-policy-binding "${AR_REPO}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${RUNNER_SA_EMAIL}" \
  --role="roles/artifactregistry.reader" \
  --quiet

# 10. Create the monthly billing budget alert at 50%, 90%, and 100% thresholds (notifications only)
# Check whether the ScamShield budget already exists on the linked billing account
if EXISTING_BUDGET="$(gcloud billing budgets list --billing-account="${BILLING_ACCOUNT}" --filter="displayName=\"${BUDGET_NAME}\"" --limit=1 --format="value(name)" 2>/dev/null)"; then
  if [[ -z "${EXISTING_BUDGET}" ]]; then
    gcloud billing budgets create \
      --billing-account="${BILLING_ACCOUNT}" \
      --display-name="${BUDGET_NAME}" \
      --budget-amount="${BUDGET_AMOUNT}" \
      --calendar-period=month \
      --filter-projects="projects/${PROJECT_ID}" \
      --threshold-rule=percent=0.50 \
      --threshold-rule=percent=0.90 \
      --threshold-rule=percent=1.00 \
      --quiet || echo "WARN: Budget creation failed; enforce USD 5 cap via Firestore 500-call limit and post-demo teardown."
  fi
else
  echo "WARN: Caller lacks billing-account permission to list/create budgets on '${BILLING_ACCOUNT}'. Relying on Firestore 500-call cap, max-instances=1, and post-demo teardown."
fi

echo "Bootstrap setup complete for project '${PROJECT_ID}' in region '${REGION}'."
