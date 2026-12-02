import knex, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { getPostgresServer } from '../../testing/migratedDatabase';
import { ManagedAgentModel } from './ManagedAgentModel';

// The actions view sleeps per row, so a read takes as long as the test asks
describe('ManagedAgentModel.withReadDeadline (PostgreSQL)', () => {
    const schema = `autopilot_timeout_${randomUUID().replaceAll('-', '')}`;
    const fastProject = randomUUID();
    const slowProject = randomUUID();
    const server = getPostgresServer();
    const connection = {
        host: server.host,
        port: server.port,
        user: server.user,
        password: server.password,
        database: server.adminDatabase,
    };
    let admin: Knex;
    let database: Knex;
    let model: ManagedAgentModel;

    const connect = (extra: Record<string, unknown> = {}) =>
        knex({
            client: 'pg',
            connection: { ...connection, ...extra },
            searchPath: [schema],
            // One pooled connection: every query reuses the timed-out one
            pool: { min: 1, max: 1 },
        });
    const backendPid = async (): Promise<number> =>
        (await database.raw('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const statementTimeout = async (): Promise<string> =>
        (await database.raw('SHOW statement_timeout')).rows[0]
            .statement_timeout;
    const slowRead = (reads: ManagedAgentModel) =>
        reads.getRecentActions(slowProject);

    beforeAll(async () => {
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

        database = connect();
        model = new ManagedAgentModel({ database });
    });

    afterAll(async () => {
        await database?.destroy();
        await admin?.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await admin?.destroy();
    });

    it('has Postgres cancel a read that outlives the deadline', async () => {
        const startedAt = Date.now();
        await expect(
            model.withReadDeadline(Date.now() + 2_000, slowRead),
        ).rejects.toMatchObject({ code: '57014' });
        expect(Date.now() - startedAt).toBeLessThan(10_000);
    });

    it('leaves no timeout on the pooled connection the next request reuses', async () => {
        const defaultTimeout = await statementTimeout();
        const pid = await backendPid();

        await expect(
            model.withReadDeadline(Date.now() + 2_000, slowRead),
        ).rejects.toMatchObject({ code: '57014' });
        await model.withReadDeadline(Date.now() + 60_000, (reads) =>
            reads.getRecentActions(fastProject),
        );

        expect(await backendPid()).toBe(pid);
        expect(await statementTimeout()).toBe(defaultTimeout);
        await expect(
            database.raw('SELECT pg_sleep(0.5) AS slept'),
        ).resolves.toBeDefined();
    });

    it('returns the read result when it finishes in time', async () => {
        const actions = await model.withReadDeadline(
            Date.now() + 60_000,
            (reads) => reads.getRecentActions(fastProject),
        );
        expect(actions).toHaveLength(1);
        expect(actions[0].projectUuid).toBe(fastProject);
    });

    it('starts no read when the deadline passes while waiting for a connection', async () => {
        const read = vi.fn(slowRead);
        const held = database.transaction(async (trx) => {
            await trx.raw('SELECT pg_sleep(0.5)');
        });

        await expect(
            model.withReadDeadline(Date.now() + 200, read),
        ).rejects.toThrow('Autopilot timed out');
        await held;
        expect(read).not.toHaveBeenCalled();
    });

    it('runs the read in a read-only transaction', async () => {
        const readOnly = await model.withReadDeadline(
            Date.now() + 60_000,
            async (reads) =>
                (
                    await (reads as unknown as { database: Knex }).database.raw(
                        'SHOW transaction_read_only',
                    )
                ).rows[0].transaction_read_only,
        );
        expect(readOnly).toBe('on');
    });

    it('keeps a stricter statement_timeout already set on the connection', async () => {
        const strict = connect({ statement_timeout: 300 });
        try {
            const startedAt = Date.now();
            await expect(
                new ManagedAgentModel({
                    database: strict,
                }).withReadDeadline(Date.now() + 60_000, slowRead),
            ).rejects.toMatchObject({ code: '57014' });
            expect(Date.now() - startedAt).toBeLessThan(10_000);
        } finally {
            await strict.destroy();
        }
    });

    it('overrides a looser statement_timeout already set on the connection', async () => {
        const loose = connect({ statement_timeout: 60_000 });
        try {
            const startedAt = Date.now();
            await expect(
                new ManagedAgentModel({
                    database: loose,
                }).withReadDeadline(Date.now() + 2_000, slowRead),
            ).rejects.toMatchObject({ code: '57014' });
            expect(Date.now() - startedAt).toBeLessThan(10_000);
        } finally {
            await loose.destroy();
        }
    });
});
