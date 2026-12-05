import { describe, expect, it } from 'vitest';
import { browseStorage, STORAGE_UNSUPPORTED_FILE } from './browse';
import { createFakeStorageClient, FAKE_FORMAT } from './storage.fixtures';

const client = createFakeStorageClient({
    folders: [{ id: 'folder-finance', name: 'finance', parentId: null }],
    files: [
        {
            id: 'file-budget',
            name: 'budget.fake',
            parentId: null,
            version: 'v1',
            sheets: [],
        },
        {
            id: 'file-notes',
            name: 'notes.pdf',
            parentId: null,
            version: 'v1',
            sheets: [],
        },
    ],
});

describe('browseStorage', () => {
    it('pages a folder and marks files no format reads', async () => {
        const first = await browseStorage({
            client,
            formats: [FAKE_FORMAT],
            parentId: null,
            cursor: null,
        });
        const second = await browseStorage({
            client,
            formats: [FAKE_FORMAT],
            parentId: null,
            cursor: first.cursor,
        });

        expect(
            [...first.items, ...second.items].map(
                ({ name, unsupportedReason }) => [name, unsupportedReason],
            ),
        ).toEqual([
            ['finance', undefined],
            ['budget.fake', undefined],
            ['notes.pdf', STORAGE_UNSUPPORTED_FILE],
        ]);
        expect(second.cursor).toBeNull();
    });
});
