import { ApiConnectorType, type Explore } from '@lightdash/common';
import { buildFixtureExplores } from './liveExplores.fixtures';
import { toLiveSqlTable } from './sqlTables';

describe('toLiveSqlTable', async () => {
    const [PERFORMANCE] = await buildFixtureExplores('Search Console');
    const field = (name: string) => `${PERFORMANCE.name}_${name}`;

    it('lists a live table with every visible field by plain name and field id', () => {
        const table = toLiveSqlTable(PERFORMANCE);

        expect(table).toMatchObject({
            name: PERFORMANCE.name,
            label: PERFORMANCE.label,
            integration: ApiConnectorType.SEARCH_CONSOLE,
        });
        expect(table?.columns).toContainEqual(
            expect.objectContaining({
                fieldId: field('clicks'),
                name: 'clicks',
                kind: 'metric',
            }),
        );
        expect(table?.columns).toContainEqual(
            expect.objectContaining({
                fieldId: field('date'),
                name: 'date',
                kind: 'dimension',
            }),
        );
    });

    it('leaves hidden fields out', () => {
        const base = PERFORMANCE.tables[PERFORMANCE.baseTable];
        const hidden: Explore = {
            ...PERFORMANCE,
            tables: {
                ...PERFORMANCE.tables,
                [PERFORMANCE.baseTable]: {
                    ...base,
                    metrics: {
                        ...base.metrics,
                        clicks: { ...base.metrics.clicks, hidden: true },
                    },
                },
            },
        };

        expect(
            toLiveSqlTable(hidden)?.columns.map(({ fieldId }) => fieldId),
        ).not.toContain(field('clicks'));
    });

    it('gives no plain name to a column a joined table shares', () => {
        const base = PERFORMANCE.tables[PERFORMANCE.baseTable];
        const joined: Explore = {
            ...PERFORMANCE,
            tables: {
                ...PERFORMANCE.tables,
                other: {
                    ...base,
                    name: 'other',
                    dimensions: {},
                    metrics: {
                        clicks: { ...base.metrics.clicks, table: 'other' },
                    },
                },
            },
        };
        const clicks = toLiveSqlTable(joined)?.columns.filter(
            ({ label }) => label === base.metrics.clicks.label,
        );

        expect(clicks).toEqual([
            expect.objectContaining({ fieldId: field('clicks'), name: null }),
            expect.objectContaining({ fieldId: 'other_clicks', name: null }),
        ]);
    });

    it('is null for an explore that is not a live table', () => {
        expect(
            toLiveSqlTable({ ...PERFORMANCE, apiSource: undefined }),
        ).toBeNull();
    });
});
