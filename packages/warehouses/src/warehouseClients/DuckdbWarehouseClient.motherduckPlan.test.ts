import {
    DuckdbConnectionType,
    DucklakeCatalogType,
    DucklakeDataPathType,
    WarehouseTypes,
} from '@lightdash/common';
import * as os from 'os';
import * as path from 'path';
import { DuckdbWarehouseClient } from './DuckdbWarehouseClient';
import { ducklakeKillSwitch } from './ducklakeKillSwitch';
import * as MotherduckInstanceCache from './MotherduckInstanceCache';

const createInstanceMock = vi.fn();

vi.mock('@duckdb/node-api', () => ({
    DuckDBTypeId: { INTEGER: 4, VARCHAR: 17 },
    DuckDBInstance: {
        create: (...args: unknown[]) => createInstanceMock(...args),
    },
    version: () => 'v1.5.2',
}));

const toParseTree = (...nodes: object[]) =>
    JSON.stringify({ error: false, statements: [{ node: nodes }] });

const toBoundPlan = (...scans: string[]) =>
    JSON.stringify({
        error: false,
        plans: [
            {
                type: 'LOGICAL_PROJECTION',
                children: scans.map((name) => ({ type: 'LOGICAL_GET', name })),
            },
        ],
    });

const baseTable = {
    type: 'BASE_TABLE',
    catalog_name: 'sample_data',
    schema_name: 'who',
    table_name: 'ambient_air_quality',
};

const streamMock = vi.fn(async () => ({
    columnCount: 1,
    columnNames: () => ['n'],
    columnType: () => ({ typeId: 4 }),
    yieldRowObjectJson: async function* yieldRows() {
        yield [{ n: 1 }];
    },
}));

const mockSession = ({ ast, plan }: { ast: string; plan: string }) =>
    createInstanceMock.mockResolvedValue({
        connect: async () => ({
            run: vi.fn(async () => ({
                getRowObjects: async () => [
                    { ast, plan, explain_value: 'PROJECTION' },
                ],
            })),
            stream: streamMock,
            extractStatements: vi.fn(async () => ({
                count: 1,
                prepare: async () => ({
                    statementType: 1,
                    destroySync: vi.fn(),
                }),
            })),
            interrupt: vi.fn(),
            closeSync: vi.fn(),
            disconnectSync: vi.fn(),
        }),
        closeSync: vi.fn(),
    });

const createMotherduckClient = () =>
    new DuckdbWarehouseClient({
        type: WarehouseTypes.DUCKDB,
        connectionType: DuckdbConnectionType.MOTHERDUCK,
        database: 'analytics',
        schema: 'main',
        token: 'token',
    });

const createDucklakeClient = () =>
    new DuckdbWarehouseClient(
        {
            type: WarehouseTypes.DUCKDB,
            connectionType: DuckdbConnectionType.DUCKLAKE,
            schema: 'main',
            catalogAlias: 'lake',
            catalog: {
                type: DucklakeCatalogType.DUCKDB,
                path: path.join(os.tmpdir(), 'lake-catalog.duckdb'),
            },
            dataPath: {
                type: DucklakeDataPathType.LOCAL,
                path: path.join(os.tmpdir(), 'lake-data'),
            },
        },
        { allowDucklakeServerFiles: true },
    );

describe('bound plan checks on a MotherDuck session', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        MotherduckInstanceCache.resetForTesting();
        DuckdbWarehouseClient.resetSharedDuckdbStateForTesting();
    });

    afterEach(async () => {
        await MotherduckInstanceCache.closeAll('shutdown');
    });

    it('reads a table that MotherDuck binds to its remote scan', async () => {
        mockSession({
            ast: toParseTree(baseTable),
            plan: toBoundPlan('MD_REMOTE_CATALOG_TABLE'),
        });

        const result = await createMotherduckClient().runQuery(
            'SELECT count(*) AS n FROM sample_data.who.ambient_air_quality',
        );

        expect(result.rows).toEqual([{ n: 1 }]);
    });

    it('refuses the remote scan when user SQL calls it by name', async () => {
        mockSession({
            ast: toParseTree({
                type: 'TABLE_FUNCTION',
                function: {
                    function_name: 'md_remote_catalog_table',
                    catalog: '',
                    schema: '',
                    children: [],
                },
            }),
            plan: toBoundPlan('MD_REMOTE_CATALOG_TABLE'),
        });

        await expect(
            createMotherduckClient().runQuery(
                "SELECT * FROM md_remote_catalog_table('sample_data', 'who', 'ambient_air_quality')",
            ),
        ).rejects.toThrow(/function 'md_remote_catalog_table' is not allowed/);
        expect(streamMock).not.toHaveBeenCalled();
    });

    it.each(['MD_DATABASES', 'MD_REMOTE_TABLE_FUNCTION', 'READ_TEXT'])(
        'refuses %s hidden in a view',
        async (scan) => {
            mockSession({
                ast: toParseTree(baseTable),
                plan: toBoundPlan('MD_REMOTE_CATALOG_TABLE', scan),
            });

            await expect(
                createMotherduckClient().runQuery(
                    'SELECT * FROM sample_data.who.a_view',
                ),
            ).rejects.toThrow(`function '${scan}' is not allowed`);
            expect(streamMock).not.toHaveBeenCalled();
        },
    );
});

describe('bound plan checks on other sessions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(ducklakeKillSwitch, 'assertEnabled').mockImplementation(
            () => undefined,
        );
        DuckdbWarehouseClient.resetSharedDuckdbStateForTesting();
    });

    it('refuses the MotherDuck remote scan', async () => {
        mockSession({
            ast: toParseTree(baseTable),
            plan: toBoundPlan('MD_REMOTE_CATALOG_TABLE'),
        });

        await expect(
            createDucklakeClient().runQuery('SELECT * FROM lake.main.a_view'),
        ).rejects.toThrow(/function 'MD_REMOTE_CATALOG_TABLE' is not allowed/);
        expect(streamMock).not.toHaveBeenCalled();
    });
});
