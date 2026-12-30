import { expect, it } from 'vitest';
import { getAttributeSources } from './attributeSources';

const memberships = [
    { uuid: 'finance', name: 'Finance' },
    { uuid: 'sales', name: 'Sales' },
];

const direct = (values: string[]) => ({
    userUuid: 'job',
    email: '',
    values,
    value: values[0] ?? '',
});
const group = (groupUuid: string, values: string[]) => ({
    groupUuid,
    values,
    value: values[0] ?? '',
});

it('deduplicates values within each source, keeps overlaps across sources and omits defaults', () => {
    expect(
        getAttributeSources(
            {
                users: [direct(['US', 'CA', 'US'])],
                groups: [
                    group('finance', ['US', 'US', 'UK']),
                    group('sales', ['FR']),
                ],
                attributeDefaults: ['global'],
            },
            'job',
            memberships,
        ),
    ).toEqual([
        { source: 'Direct', values: ['US', 'CA'] },
        { source: 'Group: Finance', values: ['US', 'UK'] },
        { source: 'Group: Sales', values: ['FR'] },
    ]);
});

it.each([
    { user: ['CA'], team: [], source: 'Direct', values: ['CA'] },
    { user: [], team: ['US'], source: 'Group: Finance', values: ['US'] },
    { user: [], team: [], source: 'Default', values: ['UK', 'FR'] },
])(
    'uses $source when other assignments are empty',
    ({ user, team, source, values }) => {
        expect(
            getAttributeSources(
                {
                    users: [direct(user)],
                    groups: [group('finance', team)],
                    attributeDefaults: ['UK', 'FR', 'UK'],
                },
                'job',
                memberships,
            ),
        ).toEqual([{ source, values }]);
    },
);

it('returns no sources for assignments to other users and groups', () => {
    expect(
        getAttributeSources(
            {
                users: [direct(['CA'])],
                groups: [group('other', ['US'])],
                attributeDefaults: [],
            },
            'someone-else',
            memberships,
        ),
    ).toEqual([]);
});
