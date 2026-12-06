import { type ApiConnectorType } from '@lightdash/common';
import { cloneDeep } from 'es-toolkit';
import { describe, expect, it } from 'vitest';
import { type LiveCatalog } from '../catalog/catalog';
import { diffLiveCatalogs } from '../catalog/diff';
import { buildLiveModel, readLiveMetadata } from '../integration';
import { type LiveRuntime } from '../types';
import {
    defineStorageCatalog,
    readStorageTableApiName,
    toStorageTableKey,
    type StorageMetadata,
} from './catalog';
import {
    createFakeStorageClient,
    FAKE_FORMAT,
    type FakeStorage,
} from './storage.fixtures';
import { type StorageSelection } from './system';

type FakeSettings = { selection: StorageSelection };

const STORAGE: FakeStorage = {
    folders: [
        { id: 'folder-finance', name: 'finance', parentId: null },
        { id: 'folder-archive', name: 'archive', parentId: 'folder-finance' },
    ],
    files: [
        {
            id: 'file-budget',
            name: 'budget.fake',
            parentId: 'folder-finance',
            version: 'v1',
            sheets: [
                { id: '1', name: 'Q1', columns: ['Region', 'Amount'] },
                { id: '2', name: 'Q2', columns: ['Region', 'Amount'] },
                { id: '3', name: 'Notes', columns: [] },
            ],
        },
        {
            id: 'file-orders',
            name: 'orders.fake',
            parentId: 'folder-finance',
            version: 'v1',
            sheets: [{ id: '', name: null, columns: ['Order Id'] }],
        },
        {
            id: 'file-report',
            name: 'report.pdf',
            parentId: 'folder-finance',
            version: 'v1',
            sheets: [],
        },
        {
            id: 'file-old',
            name: 'old.fake',
            parentId: 'folder-archive',
            version: 'v1',
            sheets: [{ id: '', name: null, columns: ['Id'] }],
        },
        {
            id: 'file-loose',
            name: 'loose.fake',
            parentId: null,
            version: 'v7',
            sheets: [{ id: '', name: null, columns: ['Id'] }],
        },
    ],
};

const SELECTION: StorageSelection = {
    items: [
        { id: 'folder-finance', kind: 'folder', name: 'finance' },
        { id: 'file-loose', kind: 'file', name: 'loose.fake' },
    ],
};

/** A fake storage integration's model over a storage that tests change between Refreshes. */
const connectFake = (initial: FakeStorage) => {
    let storage = cloneDeep(initial);
    const catalog = defineStorageCatalog<ApiConnectorType>({
        system: { connect: () => createFakeStorageClient(storage) },
        formats: [FAKE_FORMAT],
        selectionOf: (settings) =>
            (settings as unknown as FakeSettings).selection,
    });
    const model = buildLiveModel(catalog, { declared: [] });
    const refresh = async (selection: StorageSelection = SELECTION) => {
        const scanned = await model.scan!({
            settings: { selection } as never,
            runtime: {} as LiveRuntime,
            previous: null,
        });
        const metadata = readLiveMetadata(model, scanned)!
            .metadata as StorageMetadata;
        const extension = model.extend!(metadata);
        const liveCatalog: LiveCatalog = {
            kind: model.catalog.kind,
            tables: extension.catalog?.tables ?? [],
        };
        return { metadata, extension, catalog: liveCatalog };
    };
    return {
        refresh,
        /** Replaces the storage with an edited copy of it. */
        edit: (change: (draft: FakeStorage) => FakeStorage) => {
            storage = change(cloneDeep(storage));
        },
    };
};

describe('storage catalog', () => {
    it('reads a selected folder and file into tables keyed by file and sheet id', async () => {
        const { catalog, metadata } = await connectFake(STORAGE).refresh();

        expect(
            catalog.tables.map(({ name, label, object }) => ({
                name,
                label,
                object,
            })),
        ).toEqual([
            {
                name: toStorageTableKey({
                    objectId: 'file-budget',
                    sheetId: '1',
                }),
                label: 'budget.fake · Q1',
                object: {
                    id: 'file-budget',
                    parentId: 'folder-finance',
                    sheetId: '1',
                    version: 'v1',
                },
            },
            {
                name: toStorageTableKey({
                    objectId: 'file-budget',
                    sheetId: '2',
                }),
                label: 'budget.fake · Q2',
                object: {
                    id: 'file-budget',
                    parentId: 'folder-finance',
                    sheetId: '2',
                    version: 'v1',
                },
            },
            {
                name: toStorageTableKey({
                    objectId: 'file-orders',
                    sheetId: '',
                }),
                label: 'orders.fake',
                object: {
                    id: 'file-orders',
                    parentId: 'folder-finance',
                    sheetId: '',
                    version: 'v1',
                },
            },
            {
                name: toStorageTableKey({
                    objectId: 'file-loose',
                    sheetId: '',
                }),
                label: 'loose.fake',
                object: {
                    id: 'file-loose',
                    parentId: null,
                    sheetId: '',
                    version: 'v7',
                },
            },
        ]);
        // Subfolders are not covered by a selected folder
        expect(metadata.files.map(({ id }) => id)).not.toContain('file-old');
        expect(metadata.skipped).toEqual([
            {
                id: 'file-budget',
                name: 'budget.fake',
                sheetName: 'Notes',
                reason: 'Empty',
            },
            {
                id: 'file-report',
                name: 'report.pdf',
                sheetName: null,
                reason: 'Lightdash does not read this type of file',
            },
        ]);
    });

    it('keys columns from their headers and keeps the file and sheet in the table apiName', async () => {
        const { catalog } = await connectFake(STORAGE).refresh();
        const [table] = catalog.tables;

        expect(table.columns.map(({ key, label }) => [key, label])).toEqual([
            ['region', 'Region'],
            ['amount', 'Amount'],
            // Every table counts its rows
            ['rows', 'Rows'],
        ]);
        expect(readStorageTableApiName(table.apiName!)).toEqual({
            objectId: 'file-budget',
            sheetId: '1',
        });
    });

    it('builds one explore per table, named by the table key', async () => {
        const { extension, catalog } = await connectFake(STORAGE).refresh();

        expect(extension.explores?.map(({ name }) => name)).toEqual(
            catalog.tables.map(({ name }) => name),
        );
        expect(extension.explores?.[0].label).toBe('budget.fake · Q1');
    });

    it('changes only the label when a sheet or file is renamed', async () => {
        const source = connectFake(STORAGE);
        const before = await source.refresh();
        source.edit((storage) => ({
            ...storage,
            files: storage.files.map((file, index) =>
                index === 0
                    ? {
                          ...file,
                          name: 'budget-2026.fake',
                          version: 'v2',
                          sheets: file.sheets.map((sheet) =>
                              sheet.id === '1'
                                  ? { ...sheet, name: 'First quarter' }
                                  : sheet,
                          ),
                      }
                    : file,
            ),
        }));
        const after = await source.refresh();

        expect(after.extension.explores?.map(({ name }) => name)).toEqual(
            before.extension.explores?.map(({ name }) => name),
        );
        expect(
            diffLiveCatalogs(before.catalog, after.catalog).map(
                ({ kind, label, details }) => ({ kind, label, details }),
            ),
        ).toEqual([
            {
                kind: 'changed',
                label: 'budget-2026.fake · First quarter',
                details: [
                    'label: budget.fake · Q1 → budget-2026.fake · First quarter',
                ],
            },
            {
                kind: 'changed',
                label: 'budget-2026.fake · Q2',
                details: ['label: budget.fake · Q2 → budget-2026.fake · Q2'],
            },
        ]);
    });

    it('shows a file added to or removed from a selected folder as a change on Refresh', async () => {
        const source = connectFake(STORAGE);
        const before = await source.refresh();
        source.edit((storage) => ({
            ...storage,
            files: [
                ...storage.files.filter(({ id }) => id !== 'file-orders'),
                {
                    id: 'file-new',
                    name: 'new.fake',
                    parentId: 'folder-finance',
                    version: 'v1',
                    sheets: [{ id: '', name: null, columns: ['Id'] }],
                },
            ],
        }));
        const after = await source.refresh();

        expect(
            diffLiveCatalogs(before.catalog, after.catalog).map(
                ({ kind, label }) => ({ kind, label }),
            ),
        ).toEqual([
            { kind: 'removed', label: 'orders.fake' },
            { kind: 'added', label: 'new.fake' },
        ]);
    });

    it('does not report a new version of an unchanged file as a change', async () => {
        const source = connectFake(STORAGE);
        const before = await source.refresh();
        source.edit((storage) => ({
            ...storage,
            files: storage.files.map((file, index) =>
                index === 0 ? { ...file, version: 'v2' } : file,
            ),
        }));
        const after = await source.refresh();

        expect(diffLiveCatalogs(before.catalog, after.catalog)).toEqual([]);
    });

    it('lists a selected file that is gone as skipped', async () => {
        const { metadata } = await connectFake(STORAGE).refresh({
            items: [{ id: 'file-missing', kind: 'file', name: 'gone.fake' }],
        });

        expect(metadata.files).toEqual([]);
        expect(metadata.skipped).toEqual([
            {
                id: 'file-missing',
                name: 'gone.fake',
                sheetName: null,
                reason: 'The file no longer exists or the source can no longer read it',
            },
        ]);
    });
});
