import { ApiConnectorType, DimensionType, MetricType } from '@lightdash/common';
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

describe('storage default model', () => {
    it('has a dimension per column, a row count, and a sum and average per number', async () => {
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
            ['rows_2', 'Rows', DimensionType.NUMBER],
            ['amount_sum', 'Amount sum', DimensionType.STRING],
        ]);
        expect(
            definition.metrics.map(({ name, type, sql }) => [name, type, sql]),
        ).toEqual([
            ['row_count', MetricType.COUNT, '1'],
            ['amount_sum_2', MetricType.SUM, '${TABLE}."amount"'],
            ['amount_avg', MetricType.AVERAGE, '${TABLE}."amount"'],
            ['rows_2_sum', MetricType.SUM, '${TABLE}."rows_2"'],
            ['rows_2_avg', MetricType.AVERAGE, '${TABLE}."rows_2"'],
        ]);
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
        expect(Object.keys(model.metrics ?? {})).toContain('row_count');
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
        expect(after.metrics.map(({ name }) => name)).toEqual(
            before.metrics.map(({ name }) => name),
        );
    });
});
