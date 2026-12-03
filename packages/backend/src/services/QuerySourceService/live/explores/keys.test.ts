import { ApiConnectorType } from '@lightdash/common';
import { HUBSPOT_DEAL_PROPERTIES } from '../integrations/hubspot/hubspot.fixtures';
import {
    getLiveSourceCatalog,
    getLiveSourceModels,
    toLiveSourceScan,
    type LiveSourceScan,
} from './source';

const { AIRTABLE, HUBSPOT } = ApiConnectorType;
const TABLE_ID = 'tblAbCdEfGhIjKlMn';
const MODEL = 'tblabcdefghijklmn';

const airtableBase = (
    tableName: string,
    fields: { id: string; name: string }[],
) => ({
    tables: [
        {
            id: TABLE_ID,
            name: tableName,
            fields: fields.map((field) => ({
                ...field,
                type: 'singleLineText',
            })),
        },
    ],
});

/** A Refresh after `previous`: what it stores. */
const refresh = (
    connector: ApiConnectorType,
    previous: LiveSourceScan | null,
    metadata: unknown,
): LiveSourceScan =>
    toLiveSourceScan(
        connector,
        { scan: previous },
        { at: '2026-12-03T12:00:00Z', metadata },
    );

/** Each scanned field of the model: name → [column key, vendor key, label]. */
const getScannedFields = (
    connector: ApiConnectorType,
    scan: LiveSourceScan,
    model: string,
) => {
    const state = { scan };
    const explore = getLiveSourceModels(connector, state).find(
        ({ name }) => name === model,
    );
    const table = getLiveSourceCatalog(connector, state).tables.find(
        ({ name }) => name === explore?.definition.table,
    );
    return Object.fromEntries(
        (explore?.definition.dimensions ?? [])
            .filter(({ name }) => !explore?.declaredNames.has(name))
            .map((field) => [
                field.name,
                [
                    field.column,
                    table?.columns.find(({ key }) => key === field.column)
                        ?.vendorKey,
                    field.label,
                ],
            ]),
    );
};

describe('frozen keys', () => {
    test('an Airtable field renamed upstream keeps its column key and field name', () => {
        const first = refresh(
            AIRTABLE,
            null,
            airtableBase('Tickets', [{ id: 'fld1', name: 'Status' }]),
        );
        const renamed = refresh(
            AIRTABLE,
            first,
            airtableBase('Tickets', [{ id: 'fld1', name: 'Stage' }]),
        );
        expect(getScannedFields(AIRTABLE, renamed, MODEL)).toMatchObject({
            status: ['status', 'Stage', 'Stage'],
        });
    });

    test('an Airtable table renamed upstream keeps its explore', () => {
        const first = refresh(
            AIRTABLE,
            null,
            airtableBase('Tickets', [{ id: 'fld1', name: 'Status' }]),
        );
        const renamed = refresh(
            AIRTABLE,
            first,
            airtableBase('Support tickets', [{ id: 'fld1', name: 'Status' }]),
        );
        const explore = getLiveSourceModels(AIRTABLE, {
            scan: renamed,
        }).find(({ name }) => name === MODEL);
        expect(explore?.definition.label).toBe('Support tickets');
        expect(explore?.definition.table).toBe(MODEL);
    });

    test('a HubSpot property relabelled upstream keeps its column and field', () => {
        const [text] = HUBSPOT_DEAL_PROPERTIES.results;
        const metadata = (label: string) => ({
            properties: {
                deals: {
                    results: [{ ...text, name: 'renewal_tier', label }],
                },
            },
        });
        const first = refresh(HUBSPOT, null, metadata('Before'));
        const relabelled = refresh(HUBSPOT, first, metadata('After'));
        const before = getScannedFields(HUBSPOT, first, 'deals');
        const after = getScannedFields(HUBSPOT, relabelled, 'deals');
        expect(Object.keys(before)).toContain('renewal_tier');
        expect(Object.keys(after)).toStrictEqual(Object.keys(before));
        expect(Object.values(after).map(([key]) => key)).toStrictEqual(
            Object.values(before).map(([key]) => key),
        );
    });

    test('fields that normalize alike get distinct keys, and a new one never takes an older one’s', () => {
        const first = refresh(
            AIRTABLE,
            null,
            airtableBase('Deals', [{ id: 'fld1', name: 'Deal Stage' }]),
        );
        expect(getScannedFields(AIRTABLE, first, MODEL)).toMatchObject({
            deal_stage: ['deal_stage', 'Deal Stage', 'Deal Stage'],
        });
        const added = refresh(
            AIRTABLE,
            first,
            airtableBase('Deals', [
                { id: 'fld9', name: 'deal_stage' },
                { id: 'fld1', name: 'Deal Stage' },
            ]),
        );
        expect(getScannedFields(AIRTABLE, added, MODEL)).toMatchObject({
            deal_stage: ['deal_stage', 'Deal Stage', 'Deal Stage'],
            deal_stage_2: ['deal_stage_2', 'deal_stage', 'deal_stage'],
        });
    });

    test('a source refreshed before names were stored keeps the names it built', () => {
        const stored = {
            at: '2026-11-06T12:00:00Z',
            metadata: airtableBase('Tickets', [
                { id: 'fld1', name: 'Status' },
                { id: 'fld2', name: 'Owner' },
            ]),
        };
        const built = getScannedFields(AIRTABLE, stored, MODEL);
        expect(built).toMatchObject({
            status: ['status', 'Status', 'Status'],
            owner: ['owner', 'Owner', 'Owner'],
        });
        const renamed = refresh(
            AIRTABLE,
            stored,
            airtableBase('Tickets', [
                { id: 'fld1', name: 'Stage' },
                { id: 'fld2', name: 'Owner' },
            ]),
        );
        expect(getScannedFields(AIRTABLE, renamed, MODEL)).toMatchObject({
            status: ['status', 'Stage', 'Stage'],
            owner: ['owner', 'Owner', 'Owner'],
        });
    });

    test('a field the vendor drops and adds back keeps its name', () => {
        const first = refresh(
            AIRTABLE,
            null,
            airtableBase('Tickets', [{ id: 'fld1', name: 'Status' }]),
        );
        const dropped = refresh(AIRTABLE, first, airtableBase('Tickets', []));
        const back = refresh(
            AIRTABLE,
            dropped,
            airtableBase('Tickets', [{ id: 'fld1', name: 'State' }]),
        );
        expect(getScannedFields(AIRTABLE, back, MODEL)).toMatchObject({
            status: ['status', 'State', 'State'],
        });
    });
});
