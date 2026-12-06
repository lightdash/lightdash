import DbtSchemaEditor from '../dbt/DbtSchemaEditor/DbtSchemaEditor';
import { LightdashModelEditor } from '../lightdash/LightdashModelEditor';
import { SupportedDbtAdapter } from '../types/dbt';
import { type Explore } from '../types/explore';
import {
    BinType,
    CustomDimensionType,
    DimensionType,
    FieldType,
} from '../types/field';
import { warehouseClientMock } from './exploreCompiler.mock';
import { resolveCustomDimensionWriteback } from './writebackColumn';

const modelName = 'orders';
const table = 'shop__orders';
const explore: Explore = {
    name: table,
    baseTable: table,
    label: 'Orders',
    tags: [],
    joinedTables: [],
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    tables: {
        [table]: {
            name: table,
            originalName: modelName,
            label: 'Orders',
            database: 'warehouse',
            schema: 'shop',
            sqlTable: 'shop.orders',
            dimensions: {
                amount: {
                    name: 'amount',
                    label: 'Amount',
                    table,
                    tableLabel: 'Orders',
                    fieldType: FieldType.DIMENSION,
                    type: DimensionType.NUMBER,
                    sql: '${TABLE}.amount',
                    compiledSql: '"shop__orders".amount',
                    tablesReferences: [table],
                    hidden: false,
                    index: 0,
                },
            },
            lineageGraph: {},
            metrics: {},
        },
    },
};

const dbtYaml = `version: 2
models:
  - name: orders
    columns:
      - name: amount
`;
const nativeYaml = `type: model
name: orders
sql_from: shop.orders
dimensions:
  - name: amount
    type: number
    sql: \${TABLE}.amount
`;

const bin = {
    id: 'amount_band',
    name: 'Amount band',
    table,
    type: CustomDimensionType.BIN as const,
    dimensionId: 'shop__orders_amount',
};
const findModelExplore = async () => undefined;

describe('resolveCustomDimensionWriteback', () => {
    it('writes source-local SQL to a Lightdash YAML model', async () => {
        const writeback = await resolveCustomDimensionWriteback(
            explore,
            {
                id: 'double_amount',
                name: 'Double amount',
                table,
                type: CustomDimensionType.SQL,
                dimensionType: DimensionType.NUMBER,
                sql: '${shop__orders.amount} * 2',
            },
            findModelExplore,
        );

        expect(
            new LightdashModelEditor(nativeYaml, 'models/orders.yml')
                .addCustomDimensions([writeback], warehouseClientMock)
                .toString(),
        ).toBe(`${nativeYaml}  - name: double_amount
    label: Double amount
    type: number
    sql: \${amount} * 2
`);
    });

    it('writes a fixed-width bin using the qualified dimension ID', async () => {
        const writeback = await resolveCustomDimensionWriteback(
            explore,
            {
                ...bin,
                binType: BinType.FIXED_WIDTH,
                binWidth: 10,
            },
            findModelExplore,
        );

        expect(
            new DbtSchemaEditor(dbtYaml)
                .addCustomDimensions([writeback], warehouseClientMock)
                .toString(),
        ).toBe(`${dbtYaml}        meta:
          additional_dimensions:
            amount_band:
              label: Amount band
              type: string
              sql: CONCAT(FLOOR(\${TABLE}.amount / 10) * 10, ' - ', (FLOOR(\${TABLE}.amount / 10) + 1) * 10 - 1)
`);
    });

    it('writes a custom range using the qualified dimension ID', async () => {
        const writeback = await resolveCustomDimensionWriteback(
            explore,
            {
                ...bin,
                binType: BinType.CUSTOM_RANGE,
                customRange: [{ from: 0, to: 10 }],
            },
            findModelExplore,
        );

        expect(
            new DbtSchemaEditor(dbtYaml)
                .addCustomDimensions([writeback], warehouseClientMock)
                .toString(),
        ).toBe(`${dbtYaml}        meta:
          additional_dimensions:
            amount_band:
              label: Amount band
              type: string
              sql: |-
                CASE
                            WHEN \${TABLE}.amount IS NULL THEN NULL
                WHEN \${TABLE}.amount >= 0 AND \${TABLE}.amount < 10 THEN CONCAT(0, '-', 10)
                            END
`);
    });
});
