import knex, { type Knex } from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    DeprecatedRouteUsageModel,
    type DeprecatedApiUsageWindow,
} from './DeprecatedRouteUsageModel';

const window: DeprecatedApiUsageWindow = {
    organizationUuid: 'org-1',
    period: 30,
    now: new Date('2026-12-16T12:00:00Z'),
};

const TABLE_LOOKUP = /information_schema\.tables/;

describe('DeprecatedRouteUsageModel', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    const tableLookups = () =>
        tracker.history.any.filter((query) => TABLE_LOOKUP.test(query.sql));

    it('looks up the service accounts table once for every report', async () => {
        const model = new DeprecatedRouteUsageModel({
            database: database as unknown as Knex,
        });
        tracker.on.any(TABLE_LOOKUP).response([{ table_name: 'found' }]);
        tracker.on.any(/usage_rows/).response([]);

        await model.getFilterOptions(window);
        await model.getFilterOptions(window);
        await model.getFilterOptions(window);

        expect(tableLookups()).toHaveLength(1);
    });

    it('looks the table up again after a lookup failed', async () => {
        const model = new DeprecatedRouteUsageModel({
            database: database as unknown as Knex,
        });
        tracker.on.any(TABLE_LOOKUP).simulateErrorOnce('connection lost');
        tracker.on.any(TABLE_LOOKUP).response([{ table_name: 'found' }]);
        tracker.on.any(/usage_rows/).response([]);

        await expect(model.getFilterOptions(window)).rejects.toThrow(
            'connection lost',
        );
        await model.getFilterOptions(window);
        await model.getFilterOptions(window);

        expect(tableLookups()).toHaveLength(2);
    });
});
