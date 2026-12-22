FROM gitpod/workspace-full

ENV PNPM_HOME="/home/gitpod/.local/share/pnpm"
ENV PATH="$PNPM_HOME/bin:$PATH"

# Keep the bootstrap pnpm aligned with the root packageManager field.
RUN bash -c '. /home/gitpod/.nvm/nvm.sh && nvm install 24.18 && nvm alias default 24.18 && curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION=12.28.0 sh -'

# Installing multiple versions of dbt
# dbt 1.4 is the default
RUN python3 -m venv /home/gitpod/dbt1.4
RUN /home/gitpod/dbt1.4/bin/pip install \
    "dbt-core==1.4.10" \
    "dbt-postgres~=1.4.0" 


RUN python3 -m venv /home/gitpod/dbt1.5
RUN /home/gitpod/dbt1.5/bin/pip install \
    "dbt-core==1.5.12" \
    "dbt-postgres~=1.5.0"

RUN ln -s /home/gitpod/dbt1.5/bin/dbt /home/gitpod/dbt1.5/bin/dbt1.5

# dbt-core has no fix for path-like tarball package names before 1.11.
COPY docker/dbt-tarball-names/ /tmp/dbt-tarball-names/
RUN for v in 1.4 1.5; do \
        sh /tmp/dbt-tarball-names/apply.sh /home/gitpod/dbt$v || exit 1; \
    done

ENV PATH="${PATH}:/home/gitpod/dbt1.4/bin:/home/gitpod/dbt1.5/bin"


# Install postgres
RUN sudo apt-get update \
    && sudo apt-get install -y --no-install-recommends \
    postgresql \
    && sudo apt-get clean

# Setup PostgreSQL server for user gitpod
ENV PATH="/usr/lib/postgresql/14/bin:$PATH"
USER gitpod
ENV PGDATA /home/gitpod/.pgsql
RUN PGDATA="/home/gitpod/.pgsql" \
 && mkdir -p /home/gitpod/.pg_ctl/bin /home/gitpod/.pg_ctl/sockets $PGDATA \
 && initdb -D $PGDATA \
 && printf '#!/bin/bash\npg_ctl -D /home/gitpod/.pgsql -l /home/gitpod/.pg_ctl/log "-o -k /home/gitpod/.pg_ctl/sockets" start\n' > /home/gitpod/.pg_ctl/bin/pg_start \
 && printf '#!/bin/bash\npg_ctl -D /home/gitpod/.pgsql -l /home/gitpod/.pg_ctl/log "-o -k /home/gitpod/.pg_ctl/sockets" stop\n' > /home/gitpod/.pg_ctl/bin/pg_stop \
 && chmod +x /home/gitpod/.pg_ctl/bin/*
ENV PATH="/home/gitpod/.pg_ctl/bin:$PATH"
ENV DATABASE_URL="postgresql://gitpod@localhost"
ENV PGHOSTADDR="127.0.0.1"
ENV PGHOST="localhost"
ENV PGUSER="gitpod"
ENV PGDATABASE="postgres"
ENV PGPASSWORD=""
ENV PGPORT=5432
ENV SCHEDULER_ENABLED=true
ENV SITE_URL=http://localhost:3000
ENV LIGHTDASH_SECRET="not very secret"
ENV RUDDERSTACK_WRITE_KEY=1vikeGadtB0Y0oRDFNL2Prdhkbp
ENV RUDDERSTACK_DATA_PLANE_URL=https://analytics.lightdash.com
ENV NODE_ENV=development
ENV LIGHTDASH_LOG_LEVEL=debug

# Gitpod sets the checkout path at runtime.
RUN printf '%s\n' \
    'if [ -n "${GITPOD_REPO_ROOT:-}" ] && [ -z "${DBT_DEMO_DIR:-}" ]; then' \
    '    export DBT_DEMO_DIR="$GITPOD_REPO_ROOT/examples/full-jaffle-shop-demo"' \
    'fi' >> /home/gitpod/.bashrc

USER gitpod
