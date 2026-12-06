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
    createStorageCopies,
    DEFAULT_STORAGE_COPY_LIMITS,
} from '../../storage/copy';
import { createStorageRuntime } from '../../storage/runtime';
import {
    createDirectoryBucket,
    createMemoryCopyStore,
} from '../../storage/storage.fixtures';
import {
    type LiveHttpRequest,
    type LiveRuntime,
    type LiveStorage,
} from '../../types';
import { googleDriveIntegration } from './index';
import { GOOGLE_SHEETS_TYPE, googleDriveSystem, XLSX_TYPE } from './system';

const SETTINGS: ApiSourceOf<ApiConnectorType.GOOGLE_DRIVE> = {
    connector: ApiConnectorType.GOOGLE_DRIVE,
    selection: {
        items: [
            { id: 'sheet-plan', kind: 'file', name: 'Plan' },
            { id: 'file-orders', kind: 'file', name: 'orders.csv' },
            { id: 'file-gone', kind: 'file', name: 'gone.csv' },
        ],
    },
};

const planWorkbook = async (tab: string, amount: number) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(tab);
    sheet.addRow(['Region', 'Amount']);
    sheet.addRow(['EU', amount]);
    sheet.addRow(['US', 2]);
    return Buffer.from(await workbook.xlsx.writeBuffer());
};

/** Drive as the mocked API answers it: a Sheet, a CSV and a deleted file. */
const createDrive = async ({
    tab = 'Budget',
    amount = 5,
    modifiedTime = '2026-12-01T10:00:00Z',
} = {}) => {
    const plan = await planWorkbook(tab, amount);
    const files: Record<string, object> = {
        'sheet-plan': {
            id: 'sheet-plan',
            name: 'Plan',
            mimeType: GOOGLE_SHEETS_TYPE,
            parents: ['root'],
            modifiedTime,
        },
        'file-orders': {
            id: 'file-orders',
            name: 'orders.csv',
            mimeType: 'text/csv',
            size: '30',
            parents: ['root'],
            headRevisionId: 'rev-7',
            modifiedTime,
        },
    };
    const requests: LiveHttpRequest[] = [];
    const answer = (request: LiveHttpRequest): unknown => {
        requests.push(request);
        const [, id, action] =
            request.path.match(
                /^\/drive\/v3\/files(?:\/([^/]+))?(?:\/(.+))?$/,
            ) ?? [];
        if (!id) {
            return {
                files: [
                    {
                        id: 'folder-finance',
                        name: 'finance',
                        mimeType: 'application/vnd.google-apps.folder',
                        parents: ['root'],
                    },
                    ...Object.values(files),
                ],
            };
        }
        if (!Object.hasOwn(files, id)) {
            throw new NotFoundError('File not found');
        }
        if (action === 'export') return plan;
        if (request.query?.alt === 'media') {
            return Buffer.from('order_id,amount\n1,3\n2,4\n');
        }
        return files[id];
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

describe('Google Drive', () => {
    let directory: string;

    beforeEach(async () => {
        directory = await mkdtemp(join(tmpdir(), 'google-drive-'));
    });

    afterEach(async () => {
        await rm(directory, { recursive: true, force: true });
    });

    const refresh = async (runtime: LiveRuntime) => {
        const { model } = googleDriveIntegration;
        const scanned = await model.scan!({
            settings: SETTINGS,
            runtime,
            previous: null,
        });
        const metadata = readLiveMetadata(model, scanned)!
            .metadata as StorageMetadata;
        return { metadata, extension: model.extend!(metadata) };
    };

    it('reads a picked Sheet tab by tab and a CSV as one table', async () => {
        const { runtime, requests } = await createDrive();

        const { metadata, extension } = await refresh(runtime);

        expect(
            extension.catalog!.tables!.map(({ label, object }) => [
                label,
                object?.version,
            ]),
        ).toEqual([
            ['Plan · Budget', 'sheet:2026-12-01T10:00:00Z'],
            ['orders.csv', 'rev-7'],
        ]);
        expect(metadata.skipped).toEqual([
            {
                id: 'file-gone',
                name: 'gone.csv',
                sheetName: null,
                reason: 'The file no longer exists or the source can no longer read it',
            },
        ]);
        // A Sheet is exported as xlsx; other files are downloaded as they are
        expect(
            requests
                .filter(({ binary }) => binary)
                .map(({ path, query }) => [path, query]),
        ).toEqual([
            ['/drive/v3/files/sheet-plan/export', { mimeType: XLSX_TYPE }],
            [
                '/drive/v3/files/file-orders',
                { alt: 'media', supportsAllDrives: 'true' },
            ],
        ]);
    });

    it('keeps the table and its field ids when a tab is renamed', async () => {
        const before = await refresh((await createDrive()).runtime);
        const after = await refresh(
            (await createDrive({ tab: 'Forecast' })).runtime,
        );

        const [beforeExplore] = before.extension.explores!;
        const [afterExplore] = after.extension.explores!;
        expect(afterExplore.label).toBe('Plan · Forecast');
        expect(afterExplore.name).toBe(beforeExplore.name);
        expect(afterExplore.metrics.map(({ name }) => name)).toEqual(
            beforeExplore.metrics.map(({ name }) => name),
        );
    });

    it('shows an edited cell once the cache window has passed', async () => {
        const { extension } = await refresh((await createDrive()).runtime);
        const [table] = extension.catalog!.tables!;
        const clock = { now: 0 };
        const copies = createStorageCopies({
            store: createMemoryCopyStore(),
            bucket: createDirectoryBucket(join(directory, 'bucket')),
            lock: createProcessLock(),
            limits: DEFAULT_STORAGE_COPY_LIMITS,
            directory: join(directory, 'local'),
            now: () => clock.now,
        });
        const query = async (runtime: LiveRuntime) =>
            createStorageRuntime({
                storage:
                    googleDriveIntegration.storage as unknown as LiveStorage,
                client: googleDriveSystem.connect({
                    settings: SETTINGS,
                    runtime,
                }),
                copies,
                source: {
                    organizationUuid: 'org',
                    projectUuid: 'project',
                    sourceUuid: 'source',
                    versionTtlSeconds: 300,
                },
                loadTables: async () => [table],
            }).query({
                sql: `SELECT "region", "amount" FROM "${table.name}" ORDER BY "region"`,
                limit: 10,
            });

        expect((await query((await createDrive()).runtime)).rows).toEqual([
            { region: 'EU', amount: 5 },
            { region: 'US', amount: 2 },
        ]);

        const edited = (
            await createDrive({
                amount: 9,
                modifiedTime: '2026-12-01T10:05:00Z',
            })
        ).runtime;
        clock.now = 60_000;
        expect((await query(edited)).rows[0]).toEqual({
            region: 'EU',
            amount: 5,
        });
        clock.now = 301_000;
        expect((await query(edited)).rows[0]).toEqual({
            region: 'EU',
            amount: 9,
        });
    });

    it('lists a folder with files no format reads marked', async () => {
        const { runtime } = await createDrive();
        const client = googleDriveSystem.connect({
            settings: SETTINGS,
            runtime,
        });

        const page = await client.browse({ parentId: null, cursor: null });

        expect(page.items.map(({ name, kind }) => [name, kind])).toEqual([
            ['finance', 'folder'],
            ['Plan', 'file'],
            ['orders.csv', 'file'],
        ]);
        // A Sheet reads as the workbook Drive exports
        expect(page.items[1].mimeType).toBe(XLSX_TYPE);
    });
});
