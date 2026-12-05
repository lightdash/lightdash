import { type Explore, type ExploreError } from '@lightdash/common';
import { carriedExploreSources } from './carriedExplores';

const row = (name: string, dbtSourceUuid?: string) => ({
    name,
    explore: {
        name,
        baseTable: name,
        tables: {
            [name]: { name, ...(dbtSourceUuid ? { dbtSourceUuid } : {}) },
        },
    } as unknown as Explore,
});

describe('carriedExploreSources', () => {
    test('gives each carried explore the source of its saved row', () => {
        const error = {
            name: 'broken',
            errors: [],
            dbtSourceUuid: 'finance',
        } as unknown as ExploreError;

        expect(
            carriedExploreSources(
                ['invoices', 'broken', 'virtual_view'],
                [
                    row('orders', 'core'),
                    row('invoices', 'finance'),
                    { name: 'broken', explore: error },
                    row('virtual_view'),
                ],
            ),
        ).toEqual([
            { name: 'invoices', sourceUuid: 'finance' },
            { name: 'broken', sourceUuid: 'finance' },
            { name: 'virtual_view', sourceUuid: null },
        ]);
    });

    test('gives no source to a carried name without a saved row', () => {
        expect(carriedExploreSources(['missing'], [])).toEqual([
            { name: 'missing', sourceUuid: null },
        ]);
    });
});
