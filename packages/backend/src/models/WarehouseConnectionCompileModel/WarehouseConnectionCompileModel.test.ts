import { ConflictError } from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import { WarehouseConnectionCompileModel } from './WarehouseConnectionCompileModel';

const compileLockQuery =
    'SELECT pg_try_advisory_xact_lock(1, project_id) AS locked FROM "projects" WHERE project_uuid = $1';

describe('WarehouseConnectionCompileModel.bindPrimaryDbtSource', () => {
    const model = new WarehouseConnectionCompileModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
    });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    const respond = (locked: boolean) => {
        tracker.on.select(compileLockQuery).response({ rows: [{ locked }] });
        tracker.on.select('projects').response([{ connection_mode: 'multi' }]);
        tracker.on.any(/INSERT INTO project_dbt_sources/).response([]);
        tracker.on.update('project_dbt_sources').response(1);
    };
    afterEach(() => {
        tracker.reset();
    });

    test('refuses a rebind while a compile of the project runs', async () => {
        respond(false);

        await expect(
            model.bindPrimaryDbtSource('project', null, {
                refuseDuringCompile: true,
            }),
        ).rejects.toThrow(
            new ConflictError(
                'A compile of this project is running. Try again when it ends.',
            ),
        );
        expect(tracker.history.update).toHaveLength(0);
    });

    test('rebinds when no compile of the project runs', async () => {
        respond(true);

        await model.bindPrimaryDbtSource('project', null, {
            refuseDuringCompile: true,
        });

        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.all.map((query) => query.sql)).toContain(
            compileLockQuery,
        );
    });

    test('does not read the compile lock unless asked', async () => {
        respond(false);
        await model.bindPrimaryDbtSource('project', null);

        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.all.map((query) => query.sql)).not.toContain(
            compileLockQuery,
        );
    });
});
