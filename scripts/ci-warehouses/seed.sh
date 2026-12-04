#!/usr/bin/env bash
# Seeds and builds the jaffle demo dbt project in the shared CI warehouses.
#
# Writes to a scratch schema unless you pass --live. Needs uv.
#
# Credentials come from one of:
#   - scripts/ci-warehouses/profiles.yml, which reads environment variables
#     (see that file for the names). This is the default.
#   - .ci-warehouses/profiles.yml, a gitignored profile of your own. The script
#     uses it when it exists.
#
# Usage:
#   scripts/ci-warehouses/seed.sh [options] [-- <extra dbt args>]
#
# Options:
#   -t, --targets <list>     Comma-separated profile targets.
#                            Default: snowflake,bigquery,trino,databricks,clickhouse
#   -s, --schema <name>      Scratch schema to write to. Default: jaffle_seed_dev
#       --live               Write to each warehouse's shared CI schema instead.
#   -p, --project-dir <dir>  dbt project. Default: examples/full-jaffle-shop-demo/dbt
#       --profiles-dir <dir> Directory holding profiles.yml.
#       --skip-seed          Run models only.
#
# Examples:
#   scripts/ci-warehouses/seed.sh -t snowflake -- --select +orders
#   scripts/ci-warehouses/seed.sh --live
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
TARGETS="snowflake,bigquery,trino,databricks,clickhouse"
SCHEMA="jaffle_seed_dev"
LIVE=0
SKIP_SEED=0
PROJECT_DIR="$ROOT/examples/full-jaffle-shop-demo/dbt"
PROFILES_DIR="$SCRIPT_DIR"
if [[ -f "$ROOT/.ci-warehouses/profiles.yml" ]]; then
    PROFILES_DIR="$ROOT/.ci-warehouses"
fi
DBT_ARGS=()

while [[ $# -gt 0 ]]; do
    case "$1" in
        -t | --targets) TARGETS="$2"; shift 2 ;;
        -s | --schema) SCHEMA="$2"; shift 2 ;;
        --live) LIVE=1; shift ;;
        -p | --project-dir) PROJECT_DIR="$(cd "$2" && pwd)"; shift 2 ;;
        --profiles-dir) PROFILES_DIR="$(cd "$2" && pwd)"; shift 2 ;;
        --skip-seed) SKIP_SEED=1; shift ;;
        --) shift; DBT_ARGS=("$@"); break ;;
        -h | --help) sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "Unknown option: $1" >&2; exit 2 ;;
    esac
done

if [[ ! -f "$PROFILES_DIR/profiles.yml" ]]; then
    echo "No profiles.yml in $PROFILES_DIR" >&2
    exit 2
fi

# The profile reads SEED_SCHEMA and falls back to the shared CI schema.
if [[ $LIVE -eq 1 ]]; then
    unset SEED_SCHEMA
    echo "Writing to the shared CI schemas."
else
    export SEED_SCHEMA="$SCHEMA"
    echo "Writing to scratch schema: $SCHEMA"
fi

# The same path the API tests read the BigQuery service-account key from.
export BIGQUERY_KEYFILE="${BIGQUERY_KEYFILE:-$ROOT/packages/e2e/fixtures/credentials.json}"

RUN_DIR="$ROOT/.ci-warehouses/runs"
mkdir -p "$RUN_DIR"

# One adapter per environment keeps dependency resolution independent.
run_dbt() {
    local target="$1"; shift
    local extra=()
    # Trino reaches the staging Postgres through a connector that cannot create views.
    if [[ "$target" == "trino" ]]; then
        extra=(--vars '{staging_materialization: table}')
    fi
    uv run --quiet --python 3.12 \
        --with "dbt-core>=1.9,<1.11" --with "dbt-$target" \
        dbt "$@" \
        --project-dir "$PROJECT_DIR" --profiles-dir "$PROFILES_DIR" \
        --target "$target" \
        --target-path "$RUN_DIR/$target/target" --log-path "$RUN_DIR/$target/logs" \
        ${extra[@]+"${extra[@]}"}
}

seed_target() {
    local target="$1" log="$RUN_DIR/$1.log"
    : >"$log"
    if [[ $SKIP_SEED -eq 0 ]]; then
        run_dbt "$target" seed --full-refresh ${DBT_ARGS[@]+"${DBT_ARGS[@]}"} >>"$log" 2>&1
    fi
    run_dbt "$target" run --full-refresh ${DBT_ARGS[@]+"${DBT_ARGS[@]}"} >>"$log" 2>&1
}

IFS=',' read -r -a TARGET_LIST <<<"$TARGETS"
for target in "${TARGET_LIST[@]}"; do
    seed_target "$target" &
done
wait

status=0
for target in "${TARGET_LIST[@]}"; do
    log="$RUN_DIR/$target.log"
    echo
    echo "== $target ($log)"
    # dbt prints one "Done. PASS=… ERROR=…" line per command.
    if ! grep -E "^.*Done\. PASS=" "$log"; then
        echo "dbt did not finish:"
        tail -n 15 "$log"
        status=1
    fi
    if grep -qE "Done\. PASS=[0-9]+ WARN=[0-9]+ ERROR=[1-9]" "$log"; then
        status=1
        grep -E " ERROR (creating|loading)|\[ERROR" "$log" | sed 's/^/  /' | head -n 40
    fi
done
exit $status
