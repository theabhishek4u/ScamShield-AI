#!/usr/bin/env bash
set -euo pipefail

# ScamShield AI — Safe post-judging teardown script (Phase 6)
# NEVER run automatically. Run manually after judging completes to stop all ongoing spend.
# Usage: PROJECT_ID=geminisprint26del-4637 bash infra/teardown.sh

PROJECT_ID="${1:-${PROJECT_ID:-}}"
REGION="${REGION:-asia-south1}"
SERVICE_NAME="${SERVICE_NAME:-scamshield-ai}"
AR_REPO="${AR_REPO:-scamshield}"
SECRET_NAME="${SECRET_NAME:-demo-access-code}"
RUNNER_SA_NAME="${RUNNER_SA_NAME:-scamshield-runner}"
BUILDER_SA_NAME="${BUILDER_SA_NAME:-scamshield-builder}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "ERROR: PROJECT_ID is required." >&2
  exit 1
fi

BUILD_BUCKET="${PROJECT_ID}-scamshield-build"
RUNNER_SA_EMAIL="${RUNNER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
BUILDER_SA_EMAIL="${BUILDER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo "Tearing down ScamShield AI resources in project '${PROJECT_ID}' (${REGION})..."

# 1. Delete Cloud Run service
gcloud run services delete "${SERVICE_NAME}" \
  --region="${REGION}" \
  --project="${PROJECT_ID}" \
  --quiet || true

# 2. Delete Artifact Registry repository and container images
gcloud artifacts repositories delete "${AR_REPO}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" \
  --quiet || true

# 3. Delete Secret Manager secret and all versions
gcloud secrets delete "${SECRET_NAME}" \
  --project="${PROJECT_ID}" \
  --quiet || true

# 4. Delete Cloud Build staging bucket
gcloud storage rm -r "gs://${BUILD_BUCKET}" --quiet || true

# 5. Delete dedicated service accounts (optional; ignores if already absent)
gcloud iam service-accounts delete "${RUNNER_SA_EMAIL}" --project="${PROJECT_ID}" --quiet || true
gcloud iam service-accounts delete "${BUILDER_SA_EMAIL}" --project="${PROJECT_ID}" --quiet || true

echo "Teardown complete. Remaining cost: \$0.00/month."
echo "Note: Firestore '(default)' holds only the aggregate quota doc (<1 KB, within Always Free tier)."
echo "If you want to delete the Firestore database too, run: gcloud firestore databases delete --database='(default)' --project=${PROJECT_ID}"
