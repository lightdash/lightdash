import {
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    connectionUsageLabel,
    sourceNamesByConnection,
} from './connectionUsage';

const source = (
    projectDbtSourceUuid: string,
    name: string,
    isPrimary = false,
): ProjectDbtSourceSummary => ({
    projectDbtSourceUuid,
    name,
    isPrimary,
    precedence: 0,
    type: null,
    repository: null,
    branch: null,
    projectSubPath: null,
    warehouseLocation: { database: null, schema: null },
    hasCredentialError: false,
});

const bindings: DbtSourceBindings = {
    connections: [
        {
            warehouseConnectionUuid: 'pg',
            name: 'Postgres prod',
            isOriginal: true,
        },
        { warehouseConnectionUuid: 'sf', name: 'Snowflake', isOriginal: false },
        { warehouseConnectionUuid: 'adhoc', name: 'Ad hoc', isOriginal: false },
    ],
    sources: [
        { projectDbtSourceUuid: 'marketing', warehouseConnectionUuid: null },
        { projectDbtSourceUuid: 'finance', warehouseConnectionUuid: 'sf' },
    ],
};

describe('sourceNamesByConnection', () => {
    it('puts the primary source and unbound sources on the original connection', () => {
        const usage = sourceNamesByConnection(bindings, [
            source('primary', 'jaffle_shop', true),
            source('marketing', 'marketing'),
            source('finance', 'finance_models'),
        ]);
        expect(usage.get('pg')).toEqual(['jaffle_shop', 'marketing']);
        expect(usage.get('sf')).toEqual(['finance_models']);
        expect(usage.get('adhoc')).toEqual([]);
    });

    it('keeps the primary source on the original connection even with a binding row', () => {
        const usage = sourceNamesByConnection(
            {
                ...bindings,
                sources: [
                    {
                        projectDbtSourceUuid: 'primary',
                        warehouseConnectionUuid: 'sf',
                    },
                ],
            },
            [source('primary', 'jaffle_shop', true)],
        );
        expect(usage.get('pg')).toEqual(['jaffle_shop']);
        expect(usage.get('sf')).toEqual([]);
    });
});

describe('connectionUsageLabel', () => {
    it('names the sources that use a connection', () => {
        expect(connectionUsageLabel(['jaffle_shop', 'marketing'])).toBe(
            'Used by jaffle_shop, marketing',
        );
    });

    it('marks a connection that no source uses', () => {
        expect(connectionUsageLabel([])).toBe('SQL runner only');
    });
});
