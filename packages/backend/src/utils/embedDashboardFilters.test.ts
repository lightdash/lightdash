import {
    FilterInteractivityValues,
    FilterOperator,
    type AnonymousAccount,
    type DashboardDAO,
    type DashboardFilterInteractivityOptions,
    type DashboardFilterRule,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    canSearchEmbedFilterField,
    getEffectiveEmbedDashboardFilters,
    getEmbedFilterValueSearchScope,
    getEmbedSearchSiblingFilters,
} from './embedDashboardFilters';

const rule = (
    id: string,
    fieldId: string,
    values: string[],
    extra: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id,
    target: { fieldId, tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values,
    label: undefined,
    ...extra,
});

const allowedDimension = rule('allowed', 'orders_status', ['shipped']);
const restrictedDimension = rule('restricted', 'orders_customer', ['acme']);
const restrictedMetric = rule('restricted-metric', 'orders_total', ['100']);
const allowedMetric = rule('allowed-metric', 'orders_count', ['5']);

const dashboard: Pick<DashboardDAO, 'filters' | 'tiles' | 'tabs'> = {
    filters: {
        dimensions: [allowedDimension, restrictedDimension],
        metrics: [allowedMetric, restrictedMetric],
        tableCalculations: [],
    },
    tiles: [{ uuid: 'tile-uuid' }] as DashboardDAO['tiles'],
    tabs: [],
};

const some: DashboardFilterInteractivityOptions = {
    enabled: FilterInteractivityValues.some,
    allowedFilters: [allowedDimension.id, allowedMetric.id],
};

const idsOf = (rules: DashboardFilterRule[]) => rules.map(({ id }) => id);

describe('getEffectiveEmbedDashboardFilters', () => {
    describe("with 'some' filter interactivity", () => {
        it('applies an override of an allowed filter', () => {
            const changed = { ...allowedDimension, values: ['pending'] };
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [changed, restrictedDimension],
                    metrics: [allowedMetric, restrictedMetric],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toContainEqual(changed);
            expect(filters.dimensions).not.toContainEqual(allowedDimension);
        });

        it('ignores an override of a filter outside allowedFilters', () => {
            const { filters, droppedCount } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [
                        allowedDimension,
                        { ...restrictedDimension, values: ['other-customer'] },
                    ],
                    metrics: [
                        allowedMetric,
                        { ...restrictedMetric, disabled: true },
                    ],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toContainEqual(restrictedDimension);
            expect(filters.metrics).toContainEqual(restrictedMetric);
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                allowedDimension.id,
            ]);
            expect(idsOf(filters.metrics)).toEqual([
                restrictedMetric.id,
                allowedMetric.id,
            ]);
            expect(droppedCount).toBe(2);
        });

        it('keeps a filter outside allowedFilters that the request omits', () => {
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [allowedDimension],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                allowedDimension.id,
            ]);
            expect(idsOf(filters.metrics)).toEqual([restrictedMetric.id]);
        });

        it('lets the request remove an allowed filter', () => {
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                { dimensions: [], metrics: [], tableCalculations: [] },
            );
            expect(idsOf(filters.dimensions)).toEqual([restrictedDimension.id]);
        });

        it('adds a new filter on top of the restricted ones', () => {
            const added = rule('added', 'orders_customer', ['globex']);
            const { filters } = getEffectiveEmbedDashboardFilters(
                dashboard,
                'tile-uuid',
                some,
                {
                    dimensions: [added],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(idsOf(filters.dimensions)).toEqual([
                restrictedDimension.id,
                added.id,
            ]);
        });

        it('keeps a locked filter outside allowedFilters once', () => {
            const lockedRestricted = {
                ...restrictedDimension,
                lockedTabUuids: ['dashboard-uuid'],
            };
            const { filters } = getEffectiveEmbedDashboardFilters(
                {
                    ...dashboard,
                    filters: {
                        ...dashboard.filters,
                        dimensions: [allowedDimension, lockedRestricted],
                    },
                },
                'tile-uuid',
                some,
                {
                    dimensions: [{ ...lockedRestricted, values: ['other'] }],
                    metrics: [],
                    tableCalculations: [],
                },
            );
            expect(filters.dimensions).toEqual([lockedRestricted]);
        });
    });

    it("lets 'all' interactivity override any unlocked filter", () => {
        const changed = { ...restrictedDimension, values: ['other-customer'] };
        const { filters } = getEffectiveEmbedDashboardFilters(
            dashboard,
            'tile-uuid',
            { enabled: FilterInteractivityValues.all },
            { dimensions: [changed], metrics: [], tableCalculations: [] },
        );
        expect(filters.dimensions).toEqual([changed]);
    });

    it("runs the saved filters with 'none' interactivity", () => {
        const { filters } = getEffectiveEmbedDashboardFilters(
            dashboard,
            'tile-uuid',
            { enabled: FilterInteractivityValues.none },
            { dimensions: [], metrics: [], tableCalculations: [] },
        );
        expect(filters).toEqual(dashboard.filters);
    });
});

describe('getEmbedFilterValueSearchScope', () => {
    const scopeOf = (
        filtering: DashboardFilterInteractivityOptions | undefined,
        canViewExplores = false,
    ) =>
        getEmbedFilterValueSearchScope(
            {
                access: { filtering },
                organization: { organizationUuid: 'org-uuid' },
            } as AnonymousAccount,
            { can: () => canViewExplores },
            'project-uuid',
        );

    it.each([
        { filtering: undefined },
        { filtering: { enabled: FilterInteractivityValues.none } },
        {
            filtering: {
                enabled: FilterInteractivityValues.some,
                allowedFilters: [],
            },
        },
    ])('searches no field when filtering is $filtering', ({ filtering }) => {
        expect(scopeOf(filtering)).toBe('none');
    });

    it("limits 'some' interactivity to the fields of its allowed filters", () => {
        expect(scopeOf(some)).toBe('allowedFilterFields');
    });

    it.each([
        { filtering: { enabled: FilterInteractivityValues.all } },
        { filtering: { ...some, canAddFilters: true } },
    ])('searches any field when filtering is $filtering', ({ filtering }) => {
        expect(scopeOf(filtering)).toBe('anyField');
    });

    it.each([{ filtering: some }, { filtering: undefined }])(
        'searches any field when the viewer can query explores and filtering is $filtering',
        ({ filtering }) => {
            expect(scopeOf(filtering, true)).toBe('anyField');
        },
    );
});

const searchDashboard = {
    filters: dashboard.filters,
    spaceUuid: 'dashboard-space',
};

const viewer = {
    access: { filtering: some },
    organization: { organizationUuid: 'org-uuid' },
    authentication: { data: {} },
} as AnonymousAccount;

const editorOf = (writeSpaceUuid: string) =>
    ({
        ...viewer,
        embedWriteContext: { canUpdateDashboard: true },
        authentication: {
            data: { writeActions: { spaceUuid: writeSpaceUuid } },
        },
    }) as AnonymousAccount;

describe('canSearchEmbedFilterField', () => {
    it('searches the field of an allowed filter', () => {
        expect(
            canSearchEmbedFilterField(
                'allowedFilterFields',
                viewer,
                searchDashboard,
                allowedDimension.target.fieldId,
            ),
        ).toBe(true);
    });

    it.each([
        {
            field: 'a saved filter outside allowedFilters',
            fieldId: restrictedDimension.target.fieldId,
        },
        { field: 'no saved filter', fieldId: 'orders_secret' },
    ])('refuses the field of $field', ({ fieldId }) => {
        expect(
            canSearchEmbedFilterField(
                'allowedFilterFields',
                viewer,
                searchDashboard,
                fieldId,
            ),
        ).toBe(false);
    });

    it('searches any field when the scope is not limited', () => {
        expect(
            canSearchEmbedFilterField(
                'anyField',
                viewer,
                searchDashboard,
                'orders_secret',
            ),
        ).toBe(true);
    });

    it('searches no field when the scope is none', () => {
        expect(
            canSearchEmbedFilterField(
                'none',
                viewer,
                searchDashboard,
                allowedDimension.target.fieldId,
            ),
        ).toBe(false);
    });

    it('searches any field for a token that can edit the dashboard', () => {
        expect(
            canSearchEmbedFilterField(
                'allowedFilterFields',
                editorOf(searchDashboard.spaceUuid),
                searchDashboard,
                'orders_secret',
            ),
        ).toBe(true);
    });

    it('keeps the limit for a write token whose spaces exclude the dashboard', () => {
        expect(
            canSearchEmbedFilterField(
                'allowedFilterFields',
                editorOf('another-space'),
                searchDashboard,
                'orders_secret',
            ),
        ).toBe(false);
    });

    it('keeps a token that can edit the dashboard out when the scope is none', () => {
        expect(
            canSearchEmbedFilterField(
                'none',
                editorOf(searchDashboard.spaceUuid),
                searchDashboard,
                allowedDimension.target.fieldId,
            ),
        ).toBe(false);
    });
});

describe('getEmbedSearchSiblingFilters', () => {
    const siblings = {
        id: 'group',
        and: [allowedDimension, restrictedDimension],
    };

    it('drops sibling rules on fields the token cannot search', () => {
        expect(
            getEmbedSearchSiblingFilters(
                'allowedFilterFields',
                viewer,
                searchDashboard,
                siblings,
            ),
        ).toEqual({ id: 'group', and: [allowedDimension] });
    });

    it('drops every sibling rule when the scope is none', () => {
        expect(
            getEmbedSearchSiblingFilters(
                'none',
                viewer,
                searchDashboard,
                siblings,
            ),
        ).toEqual({ id: 'group', and: [] });
    });

    it('drops nested groups, which could hide a rule on another field', () => {
        expect(
            getEmbedSearchSiblingFilters(
                'allowedFilterFields',
                viewer,
                searchDashboard,
                {
                    id: 'group',
                    and: [{ id: 'nested', or: [restrictedDimension] }],
                },
            ),
        ).toEqual({ id: 'group', and: [] });
    });

    it('keeps every sibling rule when any field is searchable', () => {
        expect(
            getEmbedSearchSiblingFilters(
                'anyField',
                viewer,
                searchDashboard,
                siblings,
            ),
        ).toBe(siblings);
    });

    it('passes a missing filter group through', () => {
        expect(
            getEmbedSearchSiblingFilters(
                'allowedFilterFields',
                viewer,
                searchDashboard,
                undefined,
            ),
        ).toBeUndefined();
    });
});
