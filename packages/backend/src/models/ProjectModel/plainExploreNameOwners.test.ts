import { boundExploreName, ExploreType } from '@lightdash/common';
import {
    planPlainExploreNameOwners,
    planPrefixedExploreNames,
} from './plainExploreNameOwners';

const sources = [
    { projectDbtSourceUuid: 'primary-uuid', name: 'dbt_project' },
    { projectDbtSourceUuid: 'crm-uuid', name: 'crm' },
    { projectDbtSourceUuid: 'billing-uuid', name: 'billing' },
];

const allocation = (
    name: string,
    sourceKey: string,
    modelName = name,
    isReserved = false,
) => ({
    name,
    source_key: sourceKey,
    model_name: modelName,
    is_reserved: isReserved,
});

const cached = (
    name: string,
    sourceUuid: string | null,
    modelName: string | null = name,
    overrides: { type?: string | null; isNameCollision?: boolean } = {},
) => ({
    name,
    sourceUuid,
    modelName,
    type: overrides.type ?? null,
    isNameCollision: overrides.isNameCollision ?? false,
});

describe('planPlainExploreNameOwners', () => {
    it('takes the owner of a plain explore name from its saved allocation', () => {
        const owners = planPlainExploreNameOwners({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [
                allocation('customers', 'primary'),
                allocation('crm__customers', 'crm-uuid', 'customers'),
                allocation('invoices', 'billing-uuid'),
            ],
            cachedExplores: [],
        });

        expect(Object.fromEntries(owners)).toEqual({
            customers: {
                sourceUuid: 'primary-uuid',
                sourceName: 'dbt_project',
            },
            invoices: { sourceUuid: 'billing-uuid', sourceName: 'billing' },
        });
    });

    it('gives no owner to a reserved name or to a source that left the project', () => {
        const owners = planPlainExploreNameOwners({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [
                allocation('customers', '__reserved__', 'customers', true),
                allocation('orders', 'removed-uuid'),
            ],
            cachedExplores: [cached('customers', 'crm-uuid')],
        });

        expect(owners.size).toBe(0);
    });

    it('takes the owner from a cached explore that has no allocation yet', () => {
        const owners = planPlainExploreNameOwners({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [allocation('invoices', 'billing-uuid')],
            cachedExplores: [
                cached('customers', null),
                cached('payments', 'crm-uuid'),
                cached('crm__orders', 'crm-uuid', 'orders'),
                cached('invoices', 'crm-uuid'),
                cached('virtual_view', 'crm-uuid', 'virtual_view', {
                    type: ExploreType.VIRTUAL,
                }),
                cached('rollup', 'crm-uuid', 'rollup', {
                    type: ExploreType.PRE_AGGREGATE,
                }),
                cached('clashing', 'crm-uuid', 'clashing', {
                    isNameCollision: true,
                }),
            ],
        });

        expect(Object.fromEntries(owners)).toEqual({
            customers: {
                sourceUuid: 'primary-uuid',
                sourceName: 'dbt_project',
            },
            payments: { sourceUuid: 'crm-uuid', sourceName: 'crm' },
            invoices: { sourceUuid: 'billing-uuid', sourceName: 'billing' },
        });
    });

    it('takes the owner of a cached explore whose model name is longer than an explore name can be', () => {
        const longModelName = `wide_${'x'.repeat(300)}`;
        const owners = planPlainExploreNameOwners({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [],
            cachedExplores: [
                cached(
                    boundExploreName(longModelName),
                    'crm-uuid',
                    longModelName,
                ),
            ],
        });

        expect(Object.fromEntries(owners)).toEqual({
            [longModelName]: { sourceUuid: 'crm-uuid', sourceName: 'crm' },
        });
    });

    it('gives no owner to a cached explore with a qualified name for a long model name', () => {
        const longModelName = `wide_${'x'.repeat(300)}`;
        const owners = planPlainExploreNameOwners({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [],
            cachedExplores: [
                cached(
                    boundExploreName(`crm__${longModelName}`),
                    'crm-uuid',
                    longModelName,
                ),
            ],
        });

        expect(owners.size).toBe(0);
    });
});

describe('planPrefixedExploreNames', () => {
    it('lists each model saved with a source prefix by its model name', () => {
        const prefixed = planPrefixedExploreNames({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [
                allocation('customers', 'crm-uuid'),
                allocation('dbt_project__customers', 'primary', 'customers'),
                allocation(
                    'billing_pkg__customers',
                    'billing-uuid',
                    'customers',
                ),
                allocation('invoices', 'billing-uuid'),
            ],
        });

        expect(Object.fromEntries(prefixed)).toEqual({
            customers: [
                {
                    sourceUuid: 'primary-uuid',
                    exploreName: 'dbt_project__customers',
                },
                {
                    sourceUuid: 'billing-uuid',
                    exploreName: 'billing_pkg__customers',
                },
            ],
        });
    });

    it('leaves out a reserved name and a source that left the project', () => {
        const prefixed = planPrefixedExploreNames({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [
                allocation('customers', '__reserved__', 'customers', true),
                allocation('gone__customers', 'gone-uuid', 'customers'),
            ],
        });

        expect(prefixed.size).toBe(0);
    });

    it('treats a long plain name cut to the explore name limit as plain', () => {
        const longName = 'm'.repeat(300);
        const prefixed = planPrefixedExploreNames({
            primarySourceUuid: 'primary-uuid',
            sources,
            allocations: [
                allocation(boundExploreName(longName), 'crm-uuid', longName),
            ],
        });

        expect(prefixed.size).toBe(0);
    });
});
