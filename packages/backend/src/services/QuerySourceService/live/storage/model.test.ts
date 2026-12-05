import { ApiConnectorType, DimensionType } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { toLiveSourceModel } from '../explores/yaml';
import { readLiveMetadata } from '../integration';
import { type LiveRuntime } from '../types';
import { type StorageMetadata } from './catalog';
import { defineStorageIntegration } from './integration';
import {
    createFakeStorageClient,
    FAKE_FORMAT,
    type FakeStorage,
} from './storage.fixtures';
import { type StorageSelection } from './system';

const workbook = (sheetName: string): FakeStorage => ({
    folders: [],
    files: [
        {
            id: 'file-sales',
            name: 'sales.fake',
            parentId: null,
            version: 'v1',
            sheets: [
                {
                    id: '7',
                    name: sheetName,
                    columns: ['Region', 'Amount', 'Rows', 'Amount sum'],
                    types: [
                        DimensionType.STRING,
                        DimensionType.NUMBER,
                        DimensionType.NUMBER,
                        DimensionType.STRING,
                    ],
                },
            ],
        },
    ],
});

const explore = async (storage: FakeStorage) => {
    const integration = defineStorageIntegration({
        // A stand-in connector: the fake integration is never registered
        connector: ApiConnectorType.POSTHOG,
        label: 'Fake storage',
        connection: {} as never,
        system: { connect: () => createFakeStorageClient(storage) },
        formats: [FAKE_FORMAT],
        selectionOf: (settings) =>
            (settings as unknown as { selection: StorageSelection }).selection,
        models: { declared: [] },
        spec: {} as never,
    });
    const { model } = integration;
    const scanned = await model.scan!({
        settings: {
            selection: {
                items: [{ id: 'file-sales', kind: 'file', name: 'sales.fake' }],
            },
        } as never,
        runtime: {} as LiveRuntime,
        previous: null,
    });
    const metadata = readLiveMetadata(model, scanned)!
        .metadata as StorageMetadata;
    const [definition] = model.extend!(metadata).explores!;
    return definition;
};

describe('storage starting model', () => {
    it('has a dimension per column and no metrics', async () => {
        const definition = await explore(workbook('Sales'));

        expect(
            definition.dimensions.map(({ name, label, type }) => [
                name,
                label,
                type,
            ]),
        ).toEqual([
            ['region', 'Region', DimensionType.STRING],
            ['amount', 'Amount', DimensionType.NUMBER],
            ['rows', 'Rows', DimensionType.NUMBER],
            ['amount_sum', 'Amount sum', DimensionType.STRING],
        ]);
        // Custom metrics cover counts, sums and averages: the model adds none
        expect(definition.metrics).toEqual([]);
    });

    it('generates live YAML for the explore', async () => {
        const definition = await explore(workbook('Sales'));

        const model = toLiveSourceModel({
            sourceName: 'files',
            definition,
            aiHints: [],
        });

        expect(model.label).toBe('sales.fake · Sales');
        expect(model.sql_from).toBe(definition.table);
        expect(model.dimensions).toHaveLength(4);
        expect(Object.keys(model.metrics ?? {})).toEqual([]);
    });

    it('keeps the explore name and field ids when the sheet is renamed', async () => {
        const before = await explore(workbook('Sales'));
        const after = await explore(workbook('Revenue'));

        expect(after.label).toBe('sales.fake · Revenue');
        expect(after.name).toBe(before.name);
        expect(after.table).toBe(before.table);
        expect(after.dimensions.map(({ name }) => name)).toEqual(
            before.dimensions.map(({ name }) => name),
        );
    });
});
