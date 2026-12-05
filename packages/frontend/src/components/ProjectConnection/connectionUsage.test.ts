import {
    type DbtSourceBindings,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { sourcesByConnection } from './connectionUsage';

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

const names = (sources: ProjectDbtSourceSummary[] | undefined) =>
    (sources ?? []).map(({ name }) => name);

describe('sourcesByConnection', () => {
    it('puts the project source and unbound sources on the project connection', () => {
        const usage = sourcesByConnection(
            bindings,
            [
                source('primary', 'jaffle_shop', true),
                source('marketing', 'marketing'),
                source('finance', 'finance_models'),
            ],
            false,
        );
        expect(names(usage.get('pg'))).toEqual(['jaffle_shop', 'marketing']);
        expect(names(usage.get('sf'))).toEqual(['finance_models']);
        expect(names(usage.get('adhoc'))).toEqual([]);
    });

    const primaryOnSnowflake: DbtSourceBindings = {
        ...bindings,
        sources: [
            {
                projectDbtSourceUuid: 'primary',
                warehouseConnectionUuid: 'sf',
            },
        ],
    };

    it('keeps the project source on the project connection even with a binding row', () => {
        const usage = sourcesByConnection(
            primaryOnSnowflake,
            [source('primary', 'jaffle_shop', true)],
            false,
        );
        expect(names(usage.get('pg'))).toEqual(['jaffle_shop']);
        expect(names(usage.get('sf'))).toEqual([]);
    });

    it('puts the project source on the connection it is bound to when the first source can move', () => {
        const usage = sourcesByConnection(
            primaryOnSnowflake,
            [source('primary', 'jaffle_shop', true)],
            true,
        );
        expect(names(usage.get('pg'))).toEqual([]);
        expect(names(usage.get('sf'))).toEqual(['jaffle_shop']);
    });
});
