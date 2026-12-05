import {
    cachedExploreNamesForSources,
    cachedExploreSourcesForSources,
} from './cachedExploreSource';

const current = ['primary', 'marketing', 'finance'];
const catalog = (
    sourceUuid: string,
    packageName: string,
    nodePackageNames: string[] = [],
) => ({ sourceUuid, packageName, nodePackageNames });
const packages = [
    catalog('primary', 'core'),
    catalog('marketing', 'campaigns_project'),
    catalog('finance', 'ledger'),
];

const row = (sourceUuid: string | null, packageName = 'campaigns_project') => ({
    name: 'campaigns',
    sourceUuid,
    packageName,
});

describe('cachedExploreNamesForSources', () => {
    test.each([null, 'cli-local-source'])(
        'recovers a CLI row with source stamp %s from its persisted package',
        (stamp) => {
            expect(
                cachedExploreNamesForSources([row(stamp)], packages, current, [
                    'marketing',
                ]),
            ).toEqual(['campaigns']);
        },
    );

    test('keeps a current source stamp authoritative over package inference', () => {
        expect(
            cachedExploreNamesForSources([row('finance')], packages, current, [
                'marketing',
            ]),
        ).toEqual([]);
        expect(
            cachedExploreNamesForSources([row('finance')], packages, current, [
                'finance',
            ]),
        ).toEqual(['campaigns']);
    });

    test('does not guess when two current sources provide the same package', () => {
        expect(
            cachedExploreNamesForSources(
                [row(null)],
                [...packages, catalog('finance', 'campaigns_project')],
                current,
                ['marketing'],
            ),
        ).toEqual([]);
    });

    test('ignores a removed source and duplicate catalogs for the same current source', () => {
        expect(
            cachedExploreNamesForSources(
                [row(null)],
                [
                    ...packages,
                    packages[1],
                    catalog('removed', 'campaigns_project'),
                ],
                current,
                ['marketing'],
            ),
        ).toEqual(['campaigns']);
    });

    test('does not use another package or a bare explore name as ownership', () => {
        expect(
            cachedExploreNamesForSources(
                [
                    row(null, 'ledger'),
                    row(null, 'unknown'),
                    { ...row(null), packageName: null },
                ],
                packages,
                current,
                ['marketing'],
            ),
        ).toEqual([]);
    });

    test.each([null, 'cli-local-source'])(
        'recovers installed-package models with source stamp %s from catalog node packages',
        (stamp) => {
            const catalogs = [
                catalog('marketing', 'campaigns_project', [
                    'campaigns_project',
                    'synthetic_vendor',
                    'synthetic_vendor',
                ]),
            ];
            expect(
                cachedExploreNamesForSources(
                    [
                        row(stamp),
                        {
                            ...row(stamp, 'synthetic_vendor'),
                            name: 'vendor_receipt',
                        },
                    ],
                    catalogs,
                    current,
                    ['marketing'],
                ),
            ).toEqual(['campaigns', 'vendor_receipt']);
        },
    );

    test('rejects an installed package provided by two current source catalogs', () => {
        const catalogs = [
            catalog('marketing', 'campaigns_project', ['synthetic_vendor']),
            catalog('finance', 'ledger', ['synthetic_vendor']),
        ];
        expect(
            cachedExploreNamesForSources(
                [row(null, 'synthetic_vendor')],
                catalogs,
                current,
                ['marketing', 'finance'],
            ),
        ).toEqual([]);
    });

    test('a root package and an installed package compete in the same ownership map', () => {
        const catalogs = [
            catalog('marketing', 'campaigns_project', ['ledger']),
            catalog('finance', 'ledger'),
        ];
        expect(
            cachedExploreNamesForSources(
                [row(null, 'ledger')],
                catalogs,
                current,
                ['finance'],
            ),
        ).toEqual([]);
    });

    test('keeps a current stamp authoritative over catalog node package ownership', () => {
        const catalogs = [
            catalog('marketing', 'campaigns_project', ['synthetic_vendor']),
        ];
        expect(
            cachedExploreNamesForSources(
                [row('finance', 'synthetic_vendor')],
                catalogs,
                current,
                ['marketing'],
            ),
        ).toEqual([]);
    });

    test('returns each recovered owner for name allocation and keeps current stamps authoritative', () => {
        expect(
            cachedExploreSourcesForSources(
                [
                    row(null),
                    {
                        ...row('cli-local-source', 'synthetic_vendor'),
                        name: 'vendor_receipt',
                    },
                    { ...row('finance', 'synthetic_vendor'), name: 'ledger' },
                ],
                [
                    ...packages,
                    catalog('marketing', 'campaigns_project', [
                        'synthetic_vendor',
                    ]),
                ],
                current,
                ['marketing', 'finance'],
            ),
        ).toEqual(
            new Map([
                ['campaigns', 'marketing'],
                ['vendor_receipt', 'marketing'],
                ['ledger', 'finance'],
            ]),
        );
    });

    describe("the project's own source owns explores with no source at all", () => {
        const unstamped = [
            { ...row(null, 'core_unknown'), name: 'orders' },
            { ...row(null), packageName: null, name: 'payments' },
            row(null),
            { ...row('removed-source', 'core_unknown'), name: 'stale' },
            { ...row(null, 'synthetic_vendor'), name: 'ambiguous' },
        ];
        const catalogs = [
            ...packages,
            catalog('marketing', 'shared', ['synthetic_vendor']),
            catalog('finance', 'ledger', ['synthetic_vendor']),
        ];

        test('gives the unstamped explores without a package owner to that source', () => {
            expect(
                cachedExploreSourcesForSources(
                    unstamped,
                    catalogs,
                    current,
                    ['primary', 'marketing'],
                    'primary',
                ),
            ).toEqual(
                new Map([
                    ['orders', 'primary'],
                    ['payments', 'primary'],
                    ['campaigns', 'marketing'],
                ]),
            );
        });

        test('leaves them unowned when no source is named', () => {
            expect(
                cachedExploreNamesForSources(unstamped, catalogs, current, [
                    'primary',
                ]),
            ).toEqual([]);
        });

        test('does not give them to another requested source', () => {
            expect(
                cachedExploreSourcesForSources(
                    unstamped,
                    catalogs,
                    current,
                    ['finance'],
                    'primary',
                ),
            ).toEqual(new Map());
        });
    });

    test('keeps stamped errors even without package metadata', () => {
        expect(
            cachedExploreNamesForSources(
                [{ ...row('marketing'), packageName: null }],
                [],
                current,
                ['marketing'],
            ),
        ).toEqual(['campaigns']);
    });
});

describe('a name-conflict error explore of an additional source', () => {
    const conflict = (sourceUuid: string | null) => ({
        name: 'marketing__customers__conflict',
        sourceUuid,
        packageName: null,
    });

    test('goes with its own source when that source is removed', () => {
        expect(
            cachedExploreSourcesForSources(
                [conflict('marketing')],
                packages,
                current,
                ['marketing'],
                'primary',
            ),
        ).toEqual(new Map([['marketing__customers__conflict', 'marketing']]));
    });

    test("stays when the project's own source is removed", () => {
        expect(
            cachedExploreSourcesForSources(
                [conflict('marketing')],
                packages,
                current,
                ['primary'],
                'primary',
            ),
        ).toEqual(new Map());
    });

    test('belongs to no source while it carries no source', () => {
        expect(
            cachedExploreSourcesForSources(
                [{ ...conflict(null), isError: true }],
                packages,
                current,
                ['marketing', 'primary'],
                'primary',
            ),
        ).toEqual(new Map());
    });
});

describe('an error explore that carries no source', () => {
    const error = (sourceUuid: string | null, packageName: string | null) => ({
        name: 'broken_orders',
        sourceUuid,
        packageName,
        isError: true,
    });

    test.each([null, 'core_unknown'])(
        "is not an explore of the project's own source (package %s)",
        (packageName) => {
            expect(
                cachedExploreSourcesForSources(
                    [error(null, packageName)],
                    packages,
                    current,
                    ['primary', 'marketing'],
                    'primary',
                ),
            ).toEqual(new Map());
        },
    );

    test('still goes with the source that owns its package', () => {
        expect(
            cachedExploreSourcesForSources(
                [error(null, 'campaigns_project')],
                packages,
                current,
                ['marketing'],
                'primary',
            ),
        ).toEqual(new Map([['broken_orders', 'marketing']]));
    });

    test('goes with the source it carries', () => {
        expect(
            cachedExploreSourcesForSources(
                [
                    error('primary', null),
                    { ...error('marketing', null), name: 'broken_campaigns' },
                ],
                packages,
                current,
                ['primary', 'marketing'],
                'primary',
            ),
        ).toEqual(
            new Map([
                ['broken_orders', 'primary'],
                ['broken_campaigns', 'marketing'],
            ]),
        );
    });
});
