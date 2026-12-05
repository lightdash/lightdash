import {
    FilterOperator,
    InlineErrorType,
    type CompiledDimension,
    type CompiledMetric,
    type CompiledTable,
    type Explore,
} from '@lightdash/common';
import { planKeptJoiningExplores } from './exploresJoiningFailedSources';

const failedSource = { sourceUuid: 'source-b-uuid', sourceName: 'billing' };

type FieldPatch = Partial<
    Pick<
        CompiledDimension,
        'requiredAttributes' | 'anyAttributes' | 'compiledSql'
    >
>;

const field = <T extends CompiledDimension | CompiledMetric>(
    tableName: string,
    name: string,
    patch: FieldPatch = {},
): T =>
    ({
        name,
        table: tableName,
        sql: `\${TABLE}.${name}`,
        compiledSql: `"${tableName}".${name}`,
        ...patch,
    }) as T;

const table = (
    name: string,
    dbtSourceUuid: string,
    patch: Partial<CompiledTable> = {},
): CompiledTable =>
    ({
        name,
        label: name,
        dbtSourceUuid,
        sqlTable: `"db"."schema"."${name}"`,
        dimensions: { id: field<CompiledDimension>(name, 'id') },
        metrics: { total: field<CompiledMetric>(name, 'total') },
        ...patch,
    }) as CompiledTable;

const savedPayments = (
    patch: {
        payments?: Partial<CompiledTable>;
        customers?: Partial<CompiledTable>;
        customersSqlOn?: string;
    } = {},
): Explore =>
    ({
        name: 'payments',
        label: 'payments',
        tags: [],
        baseTable: 'payments',
        targetDatabase: 'postgres',
        joinedTables: [
            {
                table: 'customers',
                sqlOn: '',
                compiledSqlOn:
                    patch.customersSqlOn ??
                    '("payments".customer_id) = ("customers".id)',
            },
            { table: 'invoices', sqlOn: '', compiledSqlOn: '' },
        ],
        tables: {
            payments: table('payments', 'source-a-uuid', patch.payments),
            customers: table('customers', 'source-a-uuid', patch.customers),
            invoices: table('invoices', 'source-b-uuid'),
        },
    }) as Explore;

const compiledPayments = (
    patch: {
        payments?: Partial<CompiledTable>;
        customers?: Partial<CompiledTable>;
        customersSqlOn?: string;
    } = {},
): Explore => {
    const saved = savedPayments(patch);
    const { invoices, ...tables } = saved.tables;
    return {
        ...saved,
        joinedTables: saved.joinedTables.filter(
            (join) => join.table !== 'invoices',
        ),
        tables,
        warnings: [
            {
                type: InlineErrorType.MISSING_TABLE,
                message:
                    'Join "invoices" to table "billing__invoices" was skipped because source "billing" inventory is unavailable.',
                skippedJoin: {
                    alias: 'invoices',
                    modelName: 'invoices',
                    sources: [failedSource],
                },
            },
        ],
    };
};

const plan = (saved: Explore, compiled: Explore) =>
    planKeptJoiningExplores({
        staged: [compiled],
        saved: [saved],
        failedSources: [failedSource],
        connections: {
            staged: new Map([['payments', 'connection-a-uuid']]),
            saved: new Map([['payments', 'connection-a-uuid']]),
        },
        keptAt: new Date('2026-12-04T10:00:00.000Z'),
    });

const attributeRule = { team: 'finance' };
const userFilter = '"payments".region = ${lightdash.attributes.region}';
const userSql =
    'CASE WHEN ${ld.attr.role} = \'admin\' THEN "payments".amount END';

describe('a kept explore and the rules that limit who reads it', () => {
    test('keeps the saved explore when no rule that limits access changed', () => {
        const result = plan(
            savedPayments({ payments: { label: 'Old label' } }),
            compiledPayments({ payments: { label: 'New label' } }),
        );

        expect(result.kept.map(({ name }) => name)).toEqual(['payments']);
        expect(result.stagedNames).toEqual(['payments']);
        expect(result.refusedExplores).toEqual([]);
    });

    test.each([
        [
            'required attributes of table "payments"',
            {},
            { payments: { requiredAttributes: attributeRule } },
        ],
        [
            'any attributes of table "payments"',
            {},
            { payments: { anyAttributes: attributeRule } },
        ],
        [
            'required attributes of table "customers"',
            {},
            { customers: { requiredAttributes: attributeRule } },
        ],
        [
            'SQL filter of table "payments"',
            {},
            {
                payments: {
                    sqlWhere: userFilter,
                    uncompiledSqlWhere: userFilter,
                },
            },
        ],
        [
            'SQL filter of table "payments"',
            {
                payments: {
                    sqlWhere: '"payments".region = \'EU\'',
                    uncompiledSqlWhere: "${TABLE}.region = 'EU'",
                },
            },
            {
                payments: {
                    sqlWhere: '"payments".region = \'US\'',
                    uncompiledSqlWhere: "${TABLE}.region = 'US'",
                },
            },
        ],
        [
            'required and default filters of table "payments"',
            {},
            {
                payments: {
                    requiredFilters: [
                        {
                            id: 'filter-1',
                            target: { fieldRef: 'region' },
                            operator: FilterOperator.EQUALS,
                            values: ['EU'],
                        },
                    ],
                },
            },
        ],
        [
            'required and default filters of table "payments"',
            {
                payments: {
                    requiredFilters: [
                        {
                            id: 'filter-1',
                            target: { fieldRef: 'region' },
                            operator: FilterOperator.EQUALS,
                            values: ['EU'],
                            required: false,
                        },
                    ],
                },
            },
            {
                payments: {
                    requiredFilters: [
                        {
                            id: 'filter-1',
                            target: { fieldRef: 'region' },
                            operator: FilterOperator.EQUALS,
                            values: ['EU'],
                            required: true,
                        },
                    ],
                },
            },
        ],
        [
            'SQL of table "payments"',
            {},
            {
                payments: {
                    sqlTable:
                        '"db"."${lightdash.attributes.tenant}"."payments"',
                },
            },
        ],
        [
            'required attributes of field "payments.id"',
            {},
            {
                payments: {
                    dimensions: {
                        id: field<CompiledDimension>('payments', 'id', {
                            requiredAttributes: attributeRule,
                        }),
                    },
                },
            },
        ],
        [
            'any attributes of field "payments.total"',
            {},
            {
                payments: {
                    metrics: {
                        total: field<CompiledMetric>('payments', 'total', {
                            anyAttributes: attributeRule,
                        }),
                    },
                },
            },
        ],
        [
            'user attribute SQL of field "payments.id"',
            {},
            {
                payments: {
                    dimensions: {
                        id: field<CompiledDimension>('payments', 'id', {
                            compiledSql: userSql,
                        }),
                    },
                },
            },
        ],
    ])(
        'uses the new explore without the join when the %s changed',
        (description, savedPatch, compiledPatch) => {
            const compiled = compiledPayments(compiledPatch);
            const result = plan(savedPayments(savedPatch), compiled);

            expect(result.kept).toEqual([]);
            expect(result.carriedNames).toEqual([]);
            expect(result.stagedNames).toEqual([]);
            const message = `Explore "payments" is not kept from the last successful refresh because its access rules changed: ${description}. It is saved without join "invoices" until source "billing" compiles again.`;
            expect(result.warnings).toEqual([message]);
            expect(result.refusedExplores).toEqual([
                {
                    ...compiled,
                    warnings: [
                        ...(compiled.warnings ?? []),
                        { type: InlineErrorType.MISSING_TABLE, message },
                    ],
                },
            ]);
        },
    );

    test('uses the new explore without the join when a join condition that reads a user attribute changed', () => {
        const result = plan(
            savedPayments(),
            compiledPayments({
                customersSqlOn:
                    '("payments".customer_id) = ("customers".id) AND "customers".region = ${lightdash.attributes.region}',
            }),
        );

        expect(result.kept).toEqual([]);
        expect(result.warnings).toEqual([
            'Explore "payments" is not kept from the last successful refresh because its access rules changed: join condition of "customers". It is saved without join "invoices" until source "billing" compiles again.',
        ]);
    });

    test('names every rule that changed', () => {
        const result = plan(
            savedPayments(),
            compiledPayments({
                payments: { requiredAttributes: attributeRule },
                customers: { anyAttributes: attributeRule },
            }),
        );

        expect(result.warnings).toEqual([
            'Explore "payments" is not kept from the last successful refresh because its access rules changed: required attributes of table "payments", any attributes of table "customers". It is saved without join "invoices" until source "billing" compiles again.',
        ]);
    });

    test('compares the rules of the tables of both explores only, not the table of the failed source', () => {
        const saved = savedPayments();
        const result = plan(
            {
                ...saved,
                tables: {
                    ...saved.tables,
                    invoices: table('invoices', 'source-b-uuid', {
                        requiredAttributes: attributeRule,
                    }),
                },
            },
            compiledPayments(),
        );

        expect(result.kept.map(({ name }) => name)).toEqual(['payments']);
    });
});
