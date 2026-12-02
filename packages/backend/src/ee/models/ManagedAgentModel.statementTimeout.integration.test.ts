import knex, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { ManagedAgentModel } from './ManagedAgentModel';

// The actions view sleeps per row, so a read takes as long as the test asks
describe('ManagedAgentModel.withStatementTimeout (PostgreSQL)', () => {
    const schema = `autopilot_timeout_${randomUUID().replaceAll('-', '')}`;
    const fastProject = randomUUID();
    const slowProject = randomUUID();
    let admin: Knex;
    let database: Knex;
    let model: ManagedAgentModel;

    const backendPid = async (): Promise<number> =>
        (await database.raw('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const statementTimeout = async (): Promise<string> =>
        (await database.raw('SHOW statement_timeout')).rows[0]
            .statement_timeout;

    beforeAll(async () => {
        const connection = {
            host: process.env.PGHOST,
            port: Number(process.env.PGPORT ?? 5432),
            user: process.env.PGUSER,
            password: process.env.PGPASSWORD,
            database: process.env.PGDATABASE,
        };
        admin = knex({ client: 'pg', connection });
        await admin.raw(`CREATE SCHEMA ${schema}`);
        await admin.raw(`
            CREATE TABLE ${schema}.users (
                user_uuid uuid PRIMARY KEY,
                first_name text,
                last_name text
            );
            CREATE TABLE ${schema}.actions_data (
                action_uuid uuid PRIMARY KEY,
                project_uuid uuid NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                reversed_by_user_uuid uuid,
                sleep_seconds double precision NOT NULL
            );
            CREATE VIEW ${schema}.managed_agent_actions AS
                SELECT a.* FROM ${schema}.actions_data a,
                LATERAL pg_sleep(a.sleep_seconds);
        `);
        await admin(`${schema}.actions_data`).insert([
            {
                action_uuid: randomUUID(),
                project_uuid: fastProject,
                sleep_seconds: 0,
            },
            {
                action_uuid: randomUUID(),
                project_uuid: slowProject,
                sleep_seconds: 30,
            },
        ]);

        // One pooled connection: every query below reuses the timed-out one
        database = knex({
            client: 'pg',
            connection,
            searchPath: [schema],
            pool: { min: 1, max: 1 },
        });
        model = new ManagedAgentModel({ database });
    });

    afterAll(async () => {
        await database?.destroy();
        await admin?.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await admin?.destroy();
    });

    it('has Postgres cancel a read that outlives the timeout', async () => {
        const startedAt = Date.now();
        await expect(
            model.withStatementTimeout(300, (reads) =>
                reads.getRecentActions(slowProject),
            ),
        ).rejects.toMatchObject({ code: '57014' });
        expect(Date.now() - startedAt).toBeLessThan(10_000);
    });

    it('leaves no timeout on the pooled connection the next request reuses', async () => {
        const defaultTimeout = await statementTimeout();
        const pid = await backendPid();

        await expect(
            model.withStatementTimeout(300, (reads) =>
                reads.getRecentActions(slowProject),
            ),
        ).rejects.toMatchObject({ code: '57014' });
        await model.withStatementTimeout(60_000, (reads) =>
            reads.getRecentActions(fastProject),
        );

        expect(await backendPid()).toBe(pid);
        expect(await statementTimeout()).toBe(defaultTimeout);
        await expect(
            database.raw('SELECT pg_sleep(0.5) AS slept'),
        ).resolves.toBeDefined();
    });

    it('returns the read result when it finishes in time', async () => {
        const actions = await model.withStatementTimeout(60_000, (reads) =>
            reads.getRecentActions(fastProject),
        );
        expect(actions).toHaveLength(1);
        expect(actions[0].projectUuid).toBe(fastProject);
    });
});
