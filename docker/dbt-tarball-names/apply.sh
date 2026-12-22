#!/bin/sh
# Usage: apply.sh <dbt venv>. Makes `dbt deps` in a dbt-core 1.4 to 1.10 venv refuse path-like
# tarball package names, as dbt-core 1.11.16 / 1.12.6 do. Fails if any hunk does not apply.
set -eu

venv=$1
patches=$(cd "$(dirname "$0")" && pwd)
python="$venv/bin/python"

version=$("$python" -c 'import importlib.metadata; print(importlib.metadata.version("dbt-core"))')
case "$version" in
    1.[4-9].* | 1.10.*) ;;
    *) echo "apply.sh: no tarball name patch for dbt-core $version" >&2; exit 1 ;;
esac
site=$("$python" -c 'import sysconfig; print(sysconfig.get_path("purelib"))')

if [ "$(grep -c 'Use a plain name without path separators' "$site/dbt/deps/tarball.py")" = 2 ]; then
    echo "dbt-core $version in $venv: tarball name patch already applied"
else
    patch -d "$site" -p1 --forward --fuzz=0 --no-backup-if-mismatch < "$patches/dbt.patch"
fi

"$python" - <<'EOF'
import inspect
import sys

# dbt.exceptions first: importing dbt.deps.tarball first is a circular import on 1.4.
from dbt.exceptions import DependencyError
from dbt.deps.tarball import TarballPinnedPackage

args = {"tarball": "x", "package": "/tmp/x"}
if "tarball_unrendered" in inspect.signature(TarballPinnedPackage).parameters:
    args["tarball_unrendered"] = "x"
try:
    TarballPinnedPackage(**args)
except DependencyError:
    sys.exit(0)
sys.exit("apply.sh: dbt deps still accepts the tarball package name /tmp/x")
EOF
