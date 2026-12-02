import {
    planExploreNameClaims,
    type ExploreNamePolicyModel,
} from './exploreNameReservationPolicy';

const model = (
    sourceKey: string,
    modelName = 'orders',
    packageName = 'package',
    uniqueId = `model.${packageName}.${modelName}`,
): ExploreNamePolicyModel => ({
    ownerKey: JSON.stringify([sourceKey, packageName, uniqueId, modelName]),
    sourceKey,
    modelName,
});

const first = model('source-a');
const second = model('source-b');
const third = model('source-c');
const qualifiedOwners = [
    { name: 'alpha__orders', ownerKey: first.ownerKey },
    { name: 'beta__orders', ownerKey: second.ownerKey },
];

describe('planExploreNameClaims', () => {
    test('reserves the plain name and leaves both new sources to qualified claims', () => {
        expect(
            planExploreNameClaims({
                candidates: [first, second],
                savedModels: [],
                allocations: [],
            }),
        ).toEqual({ reservations: ['orders'], releases: [], plainClaims: [] });
    });

    test('keeps a saved plain owner and leaves only the newcomer to a qualified claim', () => {
        expect(
            planExploreNameClaims({
                candidates: [first, second],
                savedModels: [first],
                allocations: [{ name: 'orders', ownerKey: first.ownerKey }],
            }),
        ).toEqual({ reservations: [], releases: [], plainClaims: [] });
    });

    test('prevents a third source from claiming a reserved plain name', () => {
        expect(
            planExploreNameClaims({
                candidates: [third],
                savedModels: [first, second],
                allocations: [
                    ...qualifiedOwners,
                    { name: 'orders', ownerKey: null },
                ],
            }),
        ).toEqual({ reservations: [], releases: [], plainClaims: [] });
    });

    test('keeps a reservation while two sources with qualified names still have the model', () => {
        expect(
            planExploreNameClaims({
                candidates: [first, second],
                savedModels: [first, second],
                allocations: [
                    ...qualifiedOwners,
                    { name: 'orders', ownerKey: null },
                ],
            }),
        ).toEqual({ reservations: [], releases: [], plainClaims: [] });
    });

    test('releases a reservation when one of its two sources is removed and keeps the qualified name of the other', () => {
        expect(
            planExploreNameClaims({
                candidates: [first],
                savedModels: [first],
                allocations: [
                    qualifiedOwners[0],
                    { name: 'orders', ownerKey: null },
                ],
            }),
        ).toEqual({ reservations: [], releases: ['orders'], plainClaims: [] });
    });

    test.each([
        { candidates: [] },
        { candidates: [first, second] },
        { candidates: [third] },
    ])(
        'adds a missing reservation for qualified owners inferred from the cache with candidates $candidates',
        ({ candidates }) => {
            expect(
                planExploreNameClaims({
                    candidates,
                    savedModels: [first, second],
                    inferredModels: [first, second],
                    allocations: qualifiedOwners,
                }),
            ).toEqual({
                reservations: ['orders'],
                releases: [],
                plainClaims: [],
            });
        },
    );

    test('trusts saved qualified owners without a reservation and lets a new source claim the plain name', () => {
        expect(
            planExploreNameClaims({
                candidates: [third],
                savedModels: [first, second],
                allocations: qualifiedOwners,
            }),
        ).toEqual({
            reservations: [],
            releases: [],
            plainClaims: [{ ownerKey: third.ownerKey, name: 'orders' }],
        });
    });

    test('gives the plain name to a new source when the other source already has a qualified name', () => {
        expect(
            planExploreNameClaims({
                candidates: [second],
                savedModels: [first],
                allocations: [qualifiedOwners[0]],
            }),
        ).toEqual({
            reservations: [],
            releases: [],
            plainClaims: [{ ownerKey: second.ownerKey, name: 'orders' }],
        });
    });

    test.each([
        { candidates: [], claims: [] },
        {
            candidates: [first],
            claims: [{ ownerKey: first.ownerKey, name: 'orders' }],
        },
        {
            candidates: [third],
            claims: [{ ownerKey: third.ownerKey, name: 'orders' }],
        },
    ])(
        'releases a reservation after its owners are removed with candidates $candidates',
        ({ candidates, claims }) => {
            expect(
                planExploreNameClaims({
                    candidates,
                    savedModels: [],
                    allocations: [{ name: 'orders', ownerKey: null }],
                }),
            ).toEqual({
                reservations: [],
                releases: ['orders'],
                plainClaims: claims,
            });
        },
    );

    test('allows a fresh single source to claim the plain name', () => {
        expect(
            planExploreNameClaims({
                candidates: [first],
                savedModels: [],
                allocations: [],
            }),
        ).toEqual({
            reservations: [],
            releases: [],
            plainClaims: [{ ownerKey: first.ownerKey, name: 'orders' }],
        });
    });

    test('counts distinct sources rather than duplicate nodes or packages in one source', () => {
        const otherPackage = model('source-a', 'orders', 'other-package');
        const otherNode = model(
            'source-a',
            'orders',
            'package',
            'model.package.other-orders',
        );
        const candidates = [first, first, otherPackage, otherNode];
        const plan = planExploreNameClaims({
            candidates,
            savedModels: [first, first],
            allocations: [],
        });
        expect(plan.reservations).toEqual([]);
        expect(plan.plainClaims).toHaveLength(1);
        expect(plan.plainClaims[0].name).toBe('orders');
        expect(
            planExploreNameClaims({
                candidates: [...candidates, second],
                savedModels: [first],
                allocations: [],
            }),
        ).toEqual({ reservations: ['orders'], releases: [], plainClaims: [] });
    });

    test('does not move a saved qualified owner to an available plain name', () => {
        expect(
            planExploreNameClaims({
                candidates: [first],
                savedModels: [first],
                allocations: [qualifiedOwners[0]],
            }),
        ).toEqual({ reservations: [], releases: [], plainClaims: [] });
    });

    describe('a source that is removed and added back', () => {
        const primary = model('primary', 'customers', 'jaffle_shop');
        const yaml = model('yaml-source', 'customers', 'lightdash_yaml');
        const yamlOwnsQualifiedName = {
            name: 'yaml_source__customers',
            ownerKey: yaml.ownerKey,
        };

        test('gives the plain name back to the first source when the other source already has a qualified name', () => {
            expect(
                planExploreNameClaims({
                    candidates: [primary, yaml],
                    savedModels: [yaml],
                    allocations: [yamlOwnsQualifiedName],
                }),
            ).toEqual({
                reservations: [],
                releases: [],
                plainClaims: [
                    { ownerKey: primary.ownerKey, name: 'customers' },
                ],
            });
        });

        test('gives the plain name to an additional source added back with a new uuid', () => {
            const readded = model('pg-orders-readded', 'pg_orders');
            const clash = model('clash-source', 'pg_orders');
            expect(
                planExploreNameClaims({
                    candidates: [readded, clash],
                    savedModels: [clash],
                    allocations: [
                        { name: 'clash__pg_orders', ownerKey: clash.ownerKey },
                    ],
                }),
            ).toEqual({
                reservations: [],
                releases: [],
                plainClaims: [
                    { ownerKey: readded.ownerKey, name: 'pg_orders' },
                ],
            });
        });

        test('releases a reservation that only the first source still has and gives it the plain name', () => {
            expect(
                planExploreNameClaims({
                    candidates: [primary],
                    savedModels: [],
                    allocations: [{ name: 'customers', ownerKey: null }],
                }),
            ).toEqual({
                reservations: [],
                releases: ['customers'],
                plainClaims: [
                    { ownerKey: primary.ownerKey, name: 'customers' },
                ],
            });
        });

        test('keeps the reservation while two sources without a saved name want the plain name', () => {
            expect(
                planExploreNameClaims({
                    candidates: [first, second],
                    savedModels: [],
                    allocations: [{ name: 'orders', ownerKey: null }],
                }),
            ).toEqual({ reservations: [], releases: [], plainClaims: [] });
        });
    });

    test('sorts reservations and claims independently of source and node order', () => {
        const candidates = [
            second,
            first,
            model('source-b', 'accounts'),
            model('source-a', 'accounts'),
            model('source-a', 'items', 'z-package'),
            model('source-a', 'items', 'a-package'),
        ];
        const forward = planExploreNameClaims({
            candidates,
            savedModels: [first, second],
            inferredModels: [first, second],
            allocations: qualifiedOwners,
        });
        const reversed = planExploreNameClaims({
            candidates: [...candidates].reverse(),
            savedModels: [second, first],
            inferredModels: [second, first],
            allocations: [...qualifiedOwners].reverse(),
        });
        expect(forward).toEqual(reversed);
        expect(forward).toEqual({
            reservations: ['accounts', 'orders'],
            releases: [],
            plainClaims: [
                {
                    ownerKey: model('source-a', 'items', 'a-package').ownerKey,
                    name: 'items',
                },
            ],
        });
    });
});
