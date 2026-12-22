#!/bin/sh
# Creates the Sentry release and uploads source maps during the image build.
# SENTRY_DRY_RUN=1 checks the commands against the pinned CLI without changing anything in Sentry.
set -eu

SENTRY_CLI_VERSION=4.8.0

dry_run=""
if [ -n "${SENTRY_DRY_RUN:-}" ]; then
    dry_run="--dry-run"
    SENTRY_AUTH_TOKEN=dry-run
    SENTRY_ORG=dry-run
    SENTRY_RELEASE_VERSION=0.0.0
    SENTRY_FRONTEND_PROJECT=frontend
    SENTRY_BACKEND_PROJECT=backend
    SENTRY_ENVIRONMENT=dry-run
elif [ -z "${SENTRY_AUTH_TOKEN:-}" ] || [ -z "${SENTRY_ORG:-}" ] || [ -z "${SENTRY_RELEASE_VERSION:-}" ] \
    || [ -z "${SENTRY_FRONTEND_PROJECT:-}" ] || [ -z "${SENTRY_BACKEND_PROJECT:-}" ] || [ -z "${SENTRY_ENVIRONMENT:-}" ]; then
    exit 0
fi
export SENTRY_AUTH_TOKEN SENTRY_ORG

npm install -g "sentry@${SENTRY_CLI_VERSION}"
PATH="$(npm prefix -g)/bin:${PATH}"

release="${SENTRY_ORG}/${SENTRY_RELEASE_VERSION}"
frontend_assets=./packages/frontend/build/assets/
backend_dist=./packages/backend/dist/

sentry release create "${release}" --project "${SENTRY_FRONTEND_PROJECT},${SENTRY_BACKEND_PROJECT}" ${dry_run}

if [ -n "${dry_run}" ]; then
    # A build without the Sentry args emits no source maps
    sentry sourcemap inject "${frontend_assets}" --dry-run --allow-empty
    sentry sourcemap inject "${backend_dist}" --dry-run --allow-empty
else
    # Commit linking is metadata only, so it warns instead of blocking the release
    # SENTRY_REPO is owner/repo as named in Sentry, SENTRY_COMMIT is the bare SHA
    if [ -z "${SENTRY_REPO:-}" ] || [ -z "${SENTRY_COMMIT:-}" ] \
        || ! sentry release set-commits "${release}" --commit "${SENTRY_REPO}@${SENTRY_COMMIT}"; then
        echo "WARNING: could not link commits to Sentry release ${SENTRY_RELEASE_VERSION}"
    fi

    sentry sourcemap inject "${frontend_assets}"
    SENTRY_PROJECT="${SENTRY_FRONTEND_PROJECT}" sentry sourcemap upload "${frontend_assets}" \
        --release "${SENTRY_RELEASE_VERSION}" --url-prefix "~/assets"
    # Inject and upload can rewrite the .js files, so regenerate the precompressed copies browsers are actually served
    find "${frontend_assets}" -name '*.js.gzip' | while read -r f; do gzip -9 -n -c "${f%.gzip}" > "$f"; done

    sentry sourcemap inject "${backend_dist}"
    SENTRY_PROJECT="${SENTRY_BACKEND_PROJECT}" sentry sourcemap upload "${backend_dist}" \
        --release "${SENTRY_RELEASE_VERSION}" --url-prefix "~/"
fi

sentry release finalize "${release}" ${dry_run}
sentry release deploy "${release}" "${SENTRY_ENVIRONMENT}" ${dry_run}
