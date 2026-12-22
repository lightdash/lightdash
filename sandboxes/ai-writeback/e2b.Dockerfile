FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git \
        curl \
        ca-certificates \
        build-essential \
        gnupg \
    && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y --no-install-recommends nodejs=24.24.0-1nodesource1 \
    && rm -rf /var/lib/apt/lists/*

# Install the supported dbt versions, each in its own venv at /usr/local/dbt<X.Y>.
# We support dbt 1.8+ only: 1.8 is where dbt-core decoupled from adapters (and is
# the first version to support Python 3.12), and 1.4–1.7 are end-of-life. Pins
# mirror the production `dockerfile`. The writeback compile wrapper prepends the
# project's venv bin to PATH at run time, so the bare `dbt` the Lightdash CLI
# invokes resolves to the project's configured version (projects pinned below
# 1.8 are clamped to 1.8 — see `resolveSandboxDbtVersion`). The default `dbt`
# symlink points at the latest version for any incidental use.
RUN python3 -m venv /usr/local/dbt1.8 \
    && /usr/local/dbt1.8/bin/pip install --no-cache-dir \
        "dbt-core==1.8.8" \
        "dbt-postgres~=1.8.0" \
        "dbt-redshift~=1.8.0" \
        "dbt-snowflake~=1.8.0" \
        "dbt-bigquery~=1.8.0" \
        "dbt-databricks~=1.8.0" \
        "dbt-trino~=1.8.0" \
        "dbt-clickhouse~=1.8.0" \
        "dbt-duckdb~=1.8.0" \
    && python3 -m venv /usr/local/dbt1.9 \
    && /usr/local/dbt1.9/bin/pip install --no-cache-dir \
        "dbt-core==1.9.11" \
        "dbt-postgres~=1.9.0" \
        "dbt-redshift~=1.9.0" \
        "dbt-snowflake~=1.9.0" \
        "dbt-bigquery~=1.9.0" \
        "dbt-databricks~=1.9.0" \
        "dbt-trino~=1.9.0" \
        "dbt-clickhouse~=1.9.0" \
        "dbt-athena~=1.9.0" \
        "dbt-duckdb~=1.9.0" \
# dbt-snowflake below 1.12.4 caps certifi under 2025.4.26, which still trusts
# the distrusted emSign ECC Root CA - G3. certifi is only a CA bundle.
    && /usr/local/dbt1.9/bin/pip install --no-cache-dir --no-deps "certifi>=2026.10.19" \
    && python3 -m venv /usr/local/dbt1.10 \
    && /usr/local/dbt1.10/bin/pip install --no-cache-dir \
        "dbt-core==1.10.19" \
        "dbt-postgres~=1.10.0" \
        "dbt-redshift~=1.10.0" \
        "dbt-snowflake~=1.10.0" \
        "dbt-bigquery~=1.10.0" \
        "dbt-databricks~=1.10.0" \
        "dbt-trino~=1.10.0" \
        "dbt-clickhouse~=1.9.0" \
        "dbt-athena~=1.10.0" \
        "dbt-duckdb~=1.10.0" \
    && /usr/local/dbt1.10/bin/pip install --no-cache-dir --no-deps "certifi>=2026.10.19" \
# dbt-core 1.11.16 stops package downloads writing outside dbt_packages; dbt-databricks allows it from 1.12.
    && python3 -m venv /usr/local/dbt1.11 \
    && /usr/local/dbt1.11/bin/pip install --no-cache-dir \
        "dbt-core~=1.11.16" \
        "dbt-postgres~=1.10.0" \
        "dbt-redshift~=1.10.0" \
        "dbt-snowflake~=1.11.0" \
        "dbt-bigquery~=1.11.0" \
        "dbt-databricks~=1.12.0" \
        "dbt-trino~=1.10.0" \
        "dbt-clickhouse~=1.9.0" \
        "dbt-athena~=1.10.0" \
        "dbt-duckdb~=1.10.0" \
    && /usr/local/dbt1.11/bin/pip install --no-cache-dir --no-deps "certifi>=2026.10.19" \
# Same fix in dbt-core 1.12.6, which dbt-databricks allows from 1.13.
    && python3 -m venv /usr/local/dbt1.12 \
    && /usr/local/dbt1.12/bin/pip install --no-cache-dir \
        "dbt-core~=1.12.6" \
        "dbt-postgres~=1.10.0" \
        "dbt-redshift~=1.10.0" \
        "dbt-snowflake~=1.12.0" \
        "dbt-bigquery~=1.12.0" \
        "dbt-databricks~=1.13.0" \
        "dbt-trino~=1.10.0" \
        "dbt-clickhouse~=1.9.0" \
        "dbt-athena~=1.10.0" \
        "dbt-duckdb~=1.10.0" \
    && /usr/local/dbt1.12/bin/pip install --no-cache-dir --no-deps "certifi>=2026.10.19" \
    && ln -s /usr/local/dbt1.12/bin/dbt /usr/local/bin/dbt

# dbt-core has no fix for path-like tarball package names before 1.11.
COPY docker/dbt-tarball-names/ /tmp/dbt-tarball-names/
RUN for v in 1.8 1.9 1.10; do \
        sh /tmp/dbt-tarball-names/apply.sh /usr/local/dbt$v || exit 1; \
    done

# Socket Firewall (sfw) blocks known-malicious packages at install time.
# Install it first, then route every npm/pnpm install through it.
RUN npm install -g sfw

RUN sfw npm install -g @anthropic-ai/claude-code@2.1.284

RUN sfw npm install -g @lightdash/cli

# Install Lightdash skills into /home/user/.claude/skills (HOME at runtime) so
# the Claude Code agent discovers them, and outside the cloned repo at /home/user/repo.
RUN lightdash install-skills --path /home/user

WORKDIR /home/user
