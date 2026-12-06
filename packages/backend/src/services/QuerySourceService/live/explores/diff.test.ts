import { type LiveSourceStoredModelFile } from '@lightdash/common';
import { stringify } from 'yaml';
import { diffLiveSourceModelFiles } from './diff';

const DEALS = {
    type: 'model',
    name: 'crm_deals',
    live_source: 'crm',
    sql_from: 'deals',
    dimensions: [
        {
            name: 'stage',
            label: 'Stage',
            type: 'string',
            sql: '${TABLE}.stage',
        },
        {
            name: 'closed_at',
            label: 'Closed at',
            type: 'date',
            sql: '${TABLE}.closed_at',
            time_intervals: ['MONTH'],
        },
    ],
    metrics: {
        amount: { label: 'Amount', type: 'sum', sql: '${TABLE}.amount' },
    },
};

const file = (
    model: object,
    overrides: Partial<LiveSourceStoredModelFile> = {},
): LiveSourceStoredModelFile => ({
    model: 'deals',
    exploreName: 'crm_deals',
    yaml: stringify(model),
    stored: false,
    version: 0,
    lastEdit: null,
    missingUpstream: [],
    ...overrides,
});

const withDimensions = (dimensions: object[]) => ({ ...DEALS, dimensions });

describe('diffLiveSourceModelFiles', () => {
    it('lists nothing when no file changed', () => {
        expect(diffLiveSourceModelFiles([file(DEALS)], [file(DEALS)])).toEqual(
            [],
        );
    });

    it('shows a new label as a change that touches no field', () => {
        const [stage, closedAt] = DEALS.dimensions;
        const before = file(DEALS);
        const after = file(
            withDimensions([{ ...stage, label: 'Deal stage' }, closedAt]),
        );

        expect(diffLiveSourceModelFiles([before], [after])).toEqual([
            {
                model: 'deals',
                exploreName: 'crm_deals',
                table: 'deals',
                saved: false,
                contentBefore: before.yaml,
                contentAfter: after.yaml,
                fields: [],
            },
        ]);
        expect(after.yaml).toContain('label: Deal stage');
    });

    it('lists a removed field, and a date with each of its time intervals', () => {
        const [stage] = DEALS.dimensions;
        const [change] = diffLiveSourceModelFiles(
            [file(DEALS)],
            [file(withDimensions([stage]))],
        );

        expect(change.fields).toEqual([
            {
                fieldId: 'crm_deals_closed_at',
                name: 'closed_at',
                label: 'Closed at',
                column: 'closed_at',
                kind: 'removed',
            },
            {
                fieldId: 'crm_deals_closed_at_month',
                name: 'closed_at_month',
                label: 'Closed at month',
                column: 'closed_at',
                kind: 'removed',
            },
        ]);
    });

    it('lists a redefined metric as changed', () => {
        const [change] = diffLiveSourceModelFiles(
            [file(DEALS)],
            [
                file({
                    ...DEALS,
                    metrics: {
                        amount: {
                            label: 'Amount',
                            type: 'max',
                            sql: '${TABLE}.amount',
                        },
                    },
                }),
            ],
        );

        expect(change.fields).toEqual([
            expect.objectContaining({
                fieldId: 'crm_deals_amount',
                column: 'amount',
                kind: 'changed',
            }),
        ]);
    });

    it('shows an added explore as a new file and a removed one as deleted, with every field it had', () => {
        const before = file(DEALS);
        const added = file(
            { ...DEALS, name: 'crm_companies', sql_from: 'companies' },
            { model: 'companies', exploreName: 'crm_companies' },
        );

        const changes = diffLiveSourceModelFiles([before], [added]);

        expect(changes).toEqual([
            expect.objectContaining({
                model: 'deals',
                contentBefore: before.yaml,
                contentAfter: null,
            }),
            {
                model: 'companies',
                exploreName: 'crm_companies',
                table: 'companies',
                saved: false,
                contentBefore: null,
                contentAfter: added.yaml,
                fields: [],
            },
        ]);
        expect(changes[0].fields.map(({ name }) => name)).toEqual([
            'stage',
            'closed_at',
            'closed_at_month',
            'amount',
        ]);
    });

    it('lists the fields of saved YAML whose column a Refresh no longer finds, with the YAML unchanged', () => {
        const saved = { stored: true };
        const [change] = diffLiveSourceModelFiles(
            [file(DEALS, saved)],
            [file(DEALS, { ...saved, missingUpstream: ['closed_at'] })],
        );

        expect(change.contentBefore).toBe(change.contentAfter);
        expect(change.saved).toBe(true);
        expect(change.fields).toEqual([
            expect.objectContaining({
                name: 'closed_at',
                kind: 'missing_upstream',
            }),
            expect.objectContaining({
                name: 'closed_at_month',
                kind: 'missing_upstream',
            }),
        ]);
    });

    it('lists no field again that was already missing upstream', () => {
        const missing = { stored: true, missingUpstream: ['closed_at'] };
        expect(
            diffLiveSourceModelFiles(
                [file(DEALS, missing)],
                [file(DEALS, missing)],
            ),
        ).toEqual([]);
    });
});
