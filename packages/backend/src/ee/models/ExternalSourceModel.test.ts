import { DimensionType, ExternalSourceStatus } from '@lightdash/common';
import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    ExternalSourcesTableName,
    ExternalSourceTablesTableName,
} from '../../database/entities/externalSources';
import { ExternalSourceModel } from './ExternalSourceModel';

describe('ExternalSourceModel table listing', () => {
    let database: Knex;
    let tracker: Tracker;
    let model: ExternalSourceModel;

    beforeEach(() => {
        database = knex({ client: MockClient, dialect: 'pg' });
        tracker = getTracker();
        tracker.reset();
        model = new ExternalSourceModel({
            database,
            encryptionUtil: {} as never,
        });
    });

    afterEach(async () => {
        tracker.reset();
        await database.destroy();
    });

    test.each([ExternalSourceStatus.SYNCING, ExternalSourceStatus.ERROR])(
        'excludes retained v1 parquet while the source is %s',
        async (status) => {
            const retainedTable = {
                external_source_table_uuid: 'table-uuid',
                name: 'targets',
                version: 1,
                locator: {
                    format: 'parquet',
                    uri: 's3://bucket/table-v1.parquet',
                },
                columns: {
                    id: { reference: 'id', type: DimensionType.NUMBER },
                },
                source_status: status,
            };
            tracker.on
                .select(ExternalSourceTablesTableName)
                .response(({ sql, bindings }) => {
                    const filtersByReadySource =
                        sql.includes(ExternalSourcesTableName) &&
                        bindings.includes(ExternalSourceStatus.READY);
                    return filtersByReadySource ? [] : [retainedTable];
                });

            await expect(
                model.listReadyTables('project-uuid'),
            ).resolves.toEqual([]);
        },
    );
});
