#!/bin/bash
set -e

if [[ -z "${DBT_DEMO_DIR:-}" ]]; then
    DBT_DEMO_DIR=$(cd "$(dirname "$0")/../examples/full-jaffle-shop-demo" && pwd)
    export DBT_DEMO_DIR
fi

# delete public schema on db
psql -c 'drop schema public cascade; create schema public;'

# migrate
pnpm -F backend migrate
# seed
pnpm -F backend seed

echo "All done"
