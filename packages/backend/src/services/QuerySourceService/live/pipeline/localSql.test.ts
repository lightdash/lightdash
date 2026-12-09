import {
    BinType,
    CustomDimensionType,
    DimensionType,
    ParameterError,
    UnexpectedServerError,
} from '@lightdash/common';
import { runLiveRegroup, type LiveRegroupStep } from './localSql';
import type { LiveRows } from './pipeline';

const step = (overrides: Partial<LiveRegroupStep>): LiveRegroupStep => ({
    kind: 'regroup',
    nodeId: 'local',
    reads: 'base',
    groupBy: [],
    bins: [],
    metrics: [],
    sorts: [],
    limit: 500,
    ...overrides,
});

const NAMES: LiveRows = {
    rows: ['banana', 'Apple', null, 'apple', 'Éclair', 'eclair', 'b'].map(
        (name, index) => ({ name, n: index }),
    ),
    columns: {
        name: { reference: 'name', type: DimensionType.STRING },
        n: { reference: 'n', type: DimensionType.NUMBER },
    },
};

const byLocale = (descending: boolean) => (left: unknown, right: unknown) => {
    if (left === null) return 1;
    if (right === null) return -1;
    const order = String(left).localeCompare(String(right));
    return descending ? -order : order;
};

describe('runLiveRegroup', () => {
    it.each([false, true])(
        'sorts text as localeCompare does, missing last (descending: %s)',
        async (descending) => {
            const { rows } = await runLiveRegroup(
                step({
                    groupBy: ['name'],
                    sorts: [{ fieldId: 'name', descending }],
                }),
                { base: NAMES },
            );
            expect(rows.map(({ name }) => name)).toEqual(
                NAMES.rows.map(({ name }) => name).sort(byLocale(descending)),
            );
        },
    );

    it('takes the minimum and maximum of text as it sorts', async () => {
        const { rows, columns } = await runLiveRegroup(
            step({
                metrics: [
                    {
                        fieldId: 'first',
                        combine: 'aggregate',
                        aggregate: 'min',
                        reads: 'name',
                        type: DimensionType.NUMBER,
                    },
                    {
                        fieldId: 'last',
                        combine: 'aggregate',
                        aggregate: 'max',
                        reads: 'name',
                        type: DimensionType.NUMBER,
                    },
                ],
            }),
            { base: NAMES },
        );
        // An accent sorts after the plain letter, case after that
        expect(rows).toEqual([{ first: 'apple', last: 'Éclair' }]);
        expect(columns.first.type).toBe(DimensionType.STRING);
    });

    it('joins keys as text, so a number id matches the same id as text', async () => {
        const { rows } = await runLiveRegroup(
            step({
                joins: [
                    {
                        reads: 'accounts',
                        on: { left: 'account_id', right: 'id' },
                        type: 'left',
                    },
                ],
                groupBy: ['account_name'],
                metrics: [
                    {
                        fieldId: 'issues',
                        combine: 'aggregate',
                        aggregate: 'count',
                        reads: 'issue',
                        type: DimensionType.NUMBER,
                    },
                ],
            }),
            {
                base: {
                    rows: [
                        { issue: 1, account_id: 7 },
                        { issue: 2, account_id: 8 },
                        { issue: 3, account_id: 7 },
                    ],
                    columns: {},
                },
                accounts: {
                    rows: [{ id: '7', account_name: 'Acme' }],
                    columns: {},
                },
            },
        );
        expect(rows).toEqual([
            { account_name: 'Acme', issues: 2 },
            { account_name: null, issues: 1 },
        ]);
    });

    it('sorts bins by their place, not their label', async () => {
        const { rows } = await runLiveRegroup(
            step({
                groupBy: ['band'],
                bins: [
                    {
                        id: 'band',
                        name: 'Band',
                        table: 'base',
                        type: CustomDimensionType.BIN,
                        dimensionId: 'n',
                        binType: BinType.FIXED_WIDTH,
                        binWidth: 5,
                    },
                ],
                sorts: [{ fieldId: 'band', descending: false }],
            }),
            { base: { rows: [{ n: 12 }, { n: 3 }, { n: 7 }], columns: {} } },
        );
        // By label, "10 - 14" would come before "5 - 9"
        expect(rows).toEqual([
            { band: '0 - 4' },
            { band: '5 - 9' },
            { band: '10 - 14' },
        ]);
    });

    it('fails a group that combines rows of a metric that cannot be combined', async () => {
        await expect(
            runLiveRegroup(
                step({
                    groupBy: ['name'],
                    metrics: [{ fieldId: 'n', combine: 'only' }],
                }),
                {
                    base: {
                        rows: [
                            { name: 'a', n: 1 },
                            { name: 'a', n: 2 },
                        ],
                        columns: {},
                    },
                },
            ),
        ).rejects.toThrow(UnexpectedServerError);
    });

    it('refuses custom SQL it cannot run, naming the field', async () => {
        await expect(
            runLiveRegroup(
                step({
                    groupBy: ['ok', 'broken'],
                    derive: [
                        { fieldId: 'ok', sql: 'upper("name")', label: 'Ok' },
                        {
                            fieldId: 'broken',
                            sql: 'NOT_A_FUNCTION("name")',
                            label: 'Broken',
                        },
                    ],
                }),
                { base: NAMES },
            ),
        ).rejects.toThrow(
            expect.objectContaining({
                constructor: ParameterError,
                message: expect.stringMatching(/^Broken can't be computed/),
            }),
        );
    });
});
