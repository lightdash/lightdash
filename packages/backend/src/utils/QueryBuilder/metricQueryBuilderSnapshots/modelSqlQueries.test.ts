import { SupportedDbtAdapter, type Explore } from '@lightdash/common';
import { warehouseSqlBuilderFromType } from '@lightdash/warehouses';
import {
    EXPLORE,
    QUERY_BUILDER_UTC_TIMEZONE,
} from '../MetricQueryBuilder.mock';
import { QueryComposer } from '../QueryComposer';

const EXPLORE_WITH_MODEL_SQL: Explore = {
    ...EXPLORE,
    tables: {
        ...EXPLORE.tables,
        table1: {
            ...EXPLORE.tables.table1,
            sqlTable: `{% if ld.parameters.status == 'open' %}"db"."\${lightdash.attributes.tenant}"."open"{% else %}"db"."\${lightdash.attributes.tenant}"."all"{% endif %}`,
            sqlWhere: `region IN (\${lightdash.attributes.region})
AND owner = \${lightdash.user.email}
AND status = \${lightdash.parameters.status}
AND tag IN (\${ld.parameters.tags})
AND amount > \${ld.parameters.amount}
AND day > \${ld.parameters.day}`,
        },
    },
};

const buildQuery = (
    adapterType: SupportedDbtAdapter,
    region: string[],
    tags: string[],
) =>
    new QueryComposer(
        {
            metricQuery: {
                exploreName: EXPLORE.name,
                dimensions: ['table1_shared'],
                metrics: ['table1_metric1'],
                filters: {},
                sorts: [],
                limit: 10,
                tableCalculations: [],
            },
        },
        {
            explore: EXPLORE_WITH_MODEL_SQL,
            warehouseSqlBuilder: warehouseSqlBuilderFromType(adapterType),
            timezone: QUERY_BUILDER_UTC_TIMEZONE,
            intrinsicUserAttributes: { email: 'demo@lightdash.com' },
            userAttributes: { tenant: ['tenant_1'], region },
            availableParameterDefinitions: {
                status: { label: 'Status' },
                tags: { label: 'Tags', multiple: true },
                amount: { label: 'Amount', type: 'number' },
                day: { label: 'Day', type: 'date' },
            },
            parameters: { status: 'open', tags, amount: 5, day: '2026-01-31' },
        },
    ).getSql({ columnLimit: 10 });

describe.each(Object.values(SupportedDbtAdapter))(
    'user attributes and parameters in model SQL on %s',
    (adapterType) => {
        test('ordinary values', () => {
            expect(
                buildQuery(
                    adapterType,
                    ['EMEA', "Côte d'Ivoire"],
                    ['a', '100%'],
                ),
            ).toMatchSnapshot();
        });

        test('values that look like SQL comments or templates', () => {
            expect(
                buildQuery(
                    adapterType,
                    ['A <--> B', '$$'],
                    ['C /* d */ E', '{{ x }}'],
                ),
            ).toMatchSnapshot();
        });
    },
);
