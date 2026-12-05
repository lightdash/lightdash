import {
    ApiConnectorType,
    NotFoundError,
    type ApiSourceOf,
} from '@lightdash/common';
import * as ExcelJS from 'exceljs';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLiveMetadata } from '../../integration';
import { type StorageMetadata } from '../../storage/catalog';
import {
    createProcessLock,
    createStorageObjects,
    DEFAULT_STORAGE_COPY_LIMITS,
} from '../../storage/object';
import { createStorageRuntime } from '../../storage/runtime';
import {
    createDirectoryBucket,
    createMemoryObjectStore,
} from '../../storage/storage.fixtures';
import {
    type LiveHttpRequest,
    type LiveRuntime,
    type LiveStorage,
} from '../../types';
import { sharepointConnection } from './connection';
import { sharepointIntegration } from './index';
import { readGraphId, sharepointSystem, toGraphId } from './system';

const DRIVE = 'b!finance';
const WORKBOOK = toGraphId({ kind: 'item', driveId: DRIVE, itemId: '01BOOK' });
const CSV = toGraphId({ kind: 'item', driveId: DRIVE, itemId: '01CSV' });
const FOLDER = toGraphId({ kind: 'item', driveId: DRIVE, itemId: '01DIR' });

const SETTINGS: ApiSourceOf<ApiConnectorType.SHAREPOINT> = {
    connector: ApiConnectorType.SHAREPOINT,
    tenantId: '6c1f0bd2-1d4a-4f39-9d4e-0f9a8a3d8b11',
    selection: {
        items: [
            { id: WORKBOOK, kind: 'file', name: 'forecast.xlsx' },
            { id: FOLDER, kind: 'folder', name: 'exports' },
        ],
    },
};

const workbookBytes = async (sheetName: string, forecast: number) => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet(sheetName).addRows([
        ['Region', 'Forecast'],
        ['EU', forecast],
        ['US', 2],
    ]);
    return Buffer.from(await workbook.xlsx.writeBuffer());
};

/** Graph as the mocked API answers it, for an app granted one site. */
const createGraph = async ({
    sheetName = 'Forecast',
    forecast = 5,
    cTag = 'ctag-1',
} = {}) => {
    const book = await workbookBytes(sheetName, forecast);
    const items: Record<string, object> = {
        '01BOOK': {
            id: '01BOOK',
            name: 'forecast.xlsx',
            size: book.length,
            cTag,
            file: {
                mimeType:
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            },
            parentReference: { driveId: DRIVE, id: '01ROOT' },
        },
        '01CSV': {
            id: '01CSV',
            name: 'orders.csv',
            size: 30,
            cTag: 'ctag-csv',
            file: { mimeType: 'text/csv' },
            parentReference: { driveId: DRIVE, id: '01DIR' },
        },
        '01DIR': {
            id: '01DIR',
            name: 'exports',
            folder: { childCount: 2 },
            parentReference: { driveId: DRIVE, id: '01ROOT' },
        },
    };
    const requests: LiveHttpRequest[] = [];
    const answer = (request: LiveHttpRequest): unknown => {
        requests.push(request);
        const { path } = request;
        if (path === '/v1.0/sites') {
            // Graph lists the sites the app can read
            return {
                value: [
                    {
                        id: 'acme.sharepoint.com,1111,2222',
                        displayName: 'Finance',
                    },
                ],
            };
        }
        if (path === '/v1.0/sites/acme.sharepoint.com,1111,2222/drives') {
            return { value: [{ id: DRIVE, name: 'Documents' }] };
        }
        if (
            path === `/v1.0/drives/${encodeURIComponent(DRIVE)}/root/children`
        ) {
            return request.rawQuery === '$skiptoken=page2'
                ? { value: [items['01BOOK']] }
                : {
                      value: [items['01DIR']],
                      '@odata.nextLink': `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(DRIVE)}/root/children?$skiptoken=page2`,
                  };
        }
        const [, itemId, action] =
            path.match(/\/items\/([^/]+)(?:\/(.+))?$/) ?? [];
        if (action === 'children' && itemId === '01DIR') {
            return { value: [items['01CSV']] };
        }
        if (!itemId || !Object.hasOwn(items, itemId)) {
            throw new NotFoundError('itemNotFound');
        }
        if (action === 'content') {
            return itemId === '01BOOK'
                ? book
                : Buffer.from('order_id,amount\n1,3\n2,4\n');
        }
        return items[itemId];
    };
    const runtime: LiveRuntime = {
        send: async (request) => ({
            status: 200,
            headers: {},
            body: answer(request),
        }),
        fetch: async (request, schema) => schema.parse(answer(request)),
    };
    return { runtime, requests };
};

describe('SharePoint', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'sharepoint-'));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    const refresh = async (runtime: LiveRuntime) => {
        const { model } = sharepointIntegration;
        const scanned = await model.scan!({
            settings: SETTINGS,
            runtime,
            previous: null,
        });
        const metadata = readLiveMetadata(model, scanned)!
            .metadata as StorageMetadata;
        return model.extend!(metadata);
    };

    it('browses granted sites, their libraries and folders, page by page', async () => {
        const { runtime, requests } = await createGraph();
        const client = sharepointSystem.connect({
            settings: SETTINGS,
            runtime,
        });

        const sites = await client.browse({ parentId: null, cursor: null });
        const drives = await client.browse({
            parentId: sites.items[0].id,
            cursor: null,
        });
        const first = await client.browse({
            parentId: drives.items[0].id,
            cursor: null,
        });
        const second = await client.browse({
            parentId: drives.items[0].id,
            cursor: first.cursor,
        });

        expect(sites.items.map(({ name }) => name)).toEqual(['Finance']);
        expect(drives.items.map(({ name }) => name)).toEqual(['Documents']);
        expect(
            [...first.items, ...second.items].map(({ id, kind }) => [id, kind]),
        ).toEqual([
            [FOLDER, 'folder'],
            [WORKBOOK, 'file'],
        ]);
        expect(second.cursor).toBeNull();
        // Every call is one its access rules allow
        const { rules } = sharepointConnection.access(SETTINGS, []);
        requests.forEach(({ path }) =>
            expect(rules.some((rule) => path.startsWith(rule.path))).toBe(true),
        );
    });

    it('reads a workbook sheet by sheet and the files directly in a folder', async () => {
        const { runtime, requests } = await createGraph();

        const extension = await refresh(runtime);

        expect(
            extension.catalog!.tables!.map(({ label, file }) => [
                label,
                file?.version,
            ]),
        ).toEqual([
            ['forecast.xlsx · Forecast', 'ctag-1'],
            ['orders.csv', 'ctag-csv'],
        ]);
        expect(
            requests.filter(({ binary }) => binary).map(({ path }) => path),
        ).toEqual([
            `/v1.0/drives/${encodeURIComponent(DRIVE)}/items/01BOOK/content`,
            `/v1.0/drives/${encodeURIComponent(DRIVE)}/items/01CSV/content`,
        ]);
    });

    it('keeps the explore and its field ids when a sheet is renamed', async () => {
        const before = await refresh((await createGraph()).runtime);
        const after = await refresh(
            (await createGraph({ sheetName: 'Outlook' })).runtime,
        );

        const [beforeExplore] = before.explores!;
        const [afterExplore] = after.explores!;
        expect(afterExplore.label).toBe('forecast.xlsx · Outlook');
        expect(afterExplore.name).toBe(beforeExplore.name);
        expect(afterExplore.dimensions.map(({ name }) => name)).toEqual(
            beforeExplore.dimensions.map(({ name }) => name),
        );
    });

    it('shows an edited cell once the cache window has passed', async () => {
        const extension = await refresh((await createGraph()).runtime);
        const [table] = extension.catalog!.tables!;
        const clock = { now: 0 };
        const objects = createStorageObjects({
            store: createMemoryObjectStore(),
            bucket: createDirectoryBucket(join(directory, 'bucket')),
            lock: createProcessLock(),
            limits: DEFAULT_STORAGE_COPY_LIMITS,
            directory: join(directory, 'local'),
            now: () => clock.now,
        });
        const forecastEu = async (runtime: LiveRuntime) => {
            const { rows } = await createStorageRuntime({
                storage:
                    sharepointIntegration.storage as unknown as LiveStorage,
                client: sharepointSystem.connect({
                    settings: SETTINGS,
                    runtime,
                }),
                objects,
                source: {
                    organizationUuid: 'org',
                    projectUuid: 'project',
                    sourceUuid: 'source',
                    versionTtlSeconds: 300,
                },
                loadTables: async () => [table],
            }).query({
                sql: `SELECT "forecast" FROM "${table.name}" WHERE "region" = 'EU'`,
                limit: 10,
            });
            return rows[0].forecast;
        };

        expect(await forecastEu((await createGraph()).runtime)).toBe(5);
        const edited = (await createGraph({ forecast: 8, cTag: 'ctag-2' }))
            .runtime;
        clock.now = 60_000;
        expect(await forecastEu(edited)).toBe(5);
        clock.now = 301_000;
        expect(await forecastEu(edited)).toBe(8);
    });

    it('reads only the ids it builds', () => {
        expect(readGraphId(WORKBOOK)).toEqual({
            kind: 'item',
            driveId: DRIVE,
            itemId: '01BOOK',
        });
        expect(readGraphId('item:b!x:../../me')).toBeNull();
        expect(readGraphId('users:someone')).toBeNull();
    });
});
