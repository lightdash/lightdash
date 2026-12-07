import {
    convertLightdashModelsToDbtManifest,
    getDeferredExploreName,
    getModelsFromManifest,
    InlineErrorType,
    isExploreError,
    SupportedDbtAdapter,
    type DbtExploreIdentity,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, RawQuery, Tracker } from 'knex-mock-client';
import {
    allocateStagedExploreNames,
    getExploreIdentities,
    type ExploreNaming,
} from './exploreNameAllocation';
import {
    planPlainExploreNameOwners,
    planPrefixedExploreNames,
} from './plainExploreNameOwners';

const projectUuid = 'project-uuid';
const primaryUuid = 'primary-source';
const yamlUuid = 'yaml-source';
const saveUuid = 'save-uuid';

const identity = (
    sourceUuid: string,
    sourceName: string,
    packageName: string,
): DbtExploreIdentity => ({
    sourceUuid,
    sourceName,
    packageName,
    uniqueId: `model.${packageName}.customers`,
    modelName: 'customers',
});

const primaryCustomers = identity(primaryUuid, 'jaffle_core', 'jaffle_shop');
const yamlCustomers = identity(yamlUuid, 'lyo', 'lightdash_yaml');

const stagedExplore = (name: string, model: DbtExploreIdentity): Explore => ({
    name,
    label: 'Customers',
    tags: [],
    baseTable: name,
    joinedTables: [],
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    dbtModelIdentity: model,
    tables: {
        [name]: {
            name,
            label: 'Customers',
            database: 'analytics',
            schema: 'public',
            sqlTable: '"analytics"."public"."customers"',
            dimensions: {},
            metrics: {},
            lineageGraph: {},
            originalName: 'customers',
            dbtSourceUuid: model.sourceUuid ?? undefined,
            dbtSourceName: model.sourceName ?? undefined,
            dbtPackageName: model.packageName,
            dbtModelUniqueId: model.uniqueId,
        },
    },
});

const ownedAllocation = (
    name: string,
    sourceKey: string,
    sourceName: string | null,
    model: DbtExploreIdentity,
) => ({
    explore_name_allocation_uuid: `${name}-uuid`,
    project_uuid: projectUuid,
    name,
    source_key: sourceKey,
    source_name: sourceName,
    package_name: model.packageName,
    model_unique_id: model.uniqueId,
    model_name: model.modelName,
    is_reserved: false,
});

const reservation = (name: string) => ({
    explore_name_allocation_uuid: `${name}-reserved`,
    project_uuid: projectUuid,
    name,
    source_key: '__reserved__',
    source_name: null,
    package_name: '__reserved__',
    model_unique_id: '__reserved__',
    model_name: name,
    is_reserved: true,
});

describe('allocateStagedExploreNames', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    let tracker: Tracker;
    const table = (name: string) => (query: RawQuery) =>
        query.sql.includes(`from "${name}"`) ||
        query.sql.includes(`into "${name}"`);

    const respond = ({
        allocations,
        cached = [],
        staged,
        sourceName = 'jaffle_core',
        sources = [{ project_dbt_source_uuid: yamlUuid, name: 'lyo' }],
    }: {
        allocations: object[];
        cached?: Explore[];
        staged: Explore[];
        sourceName?: string;
        sources?: { project_dbt_source_uuid: string; name: string }[];
    }) => {
        tracker.on
            .select(table('projects'))
            .response([
                { dbt_source_uuid: primaryUuid, dbt_source_name: sourceName },
            ]);
        tracker.on.select(table('project_dbt_sources')).response(sources);
        tracker.on.select(table('cached_explore')).response(
            cached.map((explore) => ({
                name: explore.name,
                explore,
                warehouse_connection_uuid: null,
            })),
        );
        tracker.on
            .update((query) => query.sql.startsWith('update "cached_explore"'))
            .response(1);
        tracker.on
            .select(table('explore_name_allocations'))
            .response(allocations);
        tracker.on.select(table('cached_explore_staging')).response(
            staged.map((explore) => ({
                save_uuid: saveUuid,
                project_uuid: projectUuid,
                name: explore.name,
                table_names: Object.keys(explore.tables),
                explore,
            })),
        );
        tracker.on.delete(table('explore_name_allocations')).response(1);
        tracker.on.insert(table('explore_name_allocations')).response([]);
        tracker.on
            .update((query) =>
                query.sql.startsWith('update "explore_name_allocations"'),
            )
            .response(1);
        tracker.on.delete(table('cached_explore_staging')).response(1);
        tracker.on.insert(table('cached_explore_staging')).response([]);
    };

    const allocate = (
        models: DbtExploreIdentity[],
        naming: Partial<ExploreNaming> = {},
    ) =>
        database.transaction((trx) =>
            allocateStagedExploreNames(trx, projectUuid, saveUuid, {
                mode: 'refresh',
                models,
                refreshedSourceUuids: [primaryUuid, yamlUuid],
                warnings: [],
                ...naming,
            }),
        );

    const insertedNames = () =>
        tracker.history.insert
            .filter(table('explore_name_allocations'))
            .flatMap((query) =>
                query.bindings.filter((_binding, index) => index % 8 === 3),
            );

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    describe('a YAML model whose generated package name changes', () => {
        const yamlIdentity = (
            sourceUuid: string,
            sourceName: string,
            projectName: string,
        ) =>
            getExploreIdentities(
                getModelsFromManifest(
                    convertLightdashModelsToDbtManifest({
                        models: [
                            {
                                type: 'model',
                                name: 'customers',
                                sql_from: 'public.customers',
                                sourcePath: 'models/customers.yml',
                                dimensions: [],
                            },
                        ],
                        projectName,
                        adapterType: SupportedDbtAdapter.POSTGRES,
                    }),
                ).map((model) => ({
                    ...model,
                    lightdash_source_name: sourceName,
                    lightdash_source_uuid: sourceUuid,
                })),
            )[0];
        const deferred = (model: DbtExploreIdentity) =>
            stagedExplore(
                getDeferredExploreName({
                    unique_id: model.uniqueId,
                    lightdash_source_uuid: model.sourceUuid ?? undefined,
                }),
                model,
            );
        const packageName = 'lightdash_yaml_org_repo_models';
        const standalone = () => {
            const explore = stagedExplore(
                'customers',
                identity(primaryUuid, 'core', 'lightdash'),
            );
            explore.dbtModelIdentity = undefined;
            Object.assign(explore.tables.customers, {
                dbtSourceUuid: undefined,
                dbtSourceName: undefined,
                dbtModelUniqueId: undefined,
                sqlPath: 'models/customers.yml',
                ymlPath: 'models/customers.yml',
            });
            return explore;
        };

        test('keeps the first YAML explore name when a dbt source adds a model with the same name', async () => {
            const primaryYaml = yamlIdentity(primaryUuid, 'core', packageName);
            const additionalDbt = identity(yamlUuid, 'reporting', 'dbt_models');
            respond({
                sourceName: 'core',
                sources: [
                    { project_dbt_source_uuid: yamlUuid, name: 'reporting' },
                ],
                allocations: [],
                cached: [standalone()],
                staged: [primaryYaml, additionalDbt].map(deferred),
            });

            const result = await allocate([primaryYaml, additionalDbt], {
                compileSourcesIndividually: true,
            });

            expect(result.names).toEqual(['customers', 'reporting__customers']);
            expect(insertedNames()).toEqual([
                'customers',
                'reporting__customers',
            ]);
        });

        test('keeps the qualified explore name of the remaining YAML source after the owner is removed', async () => {
            const before = yamlIdentity(
                yamlUuid,
                'lyo',
                `${packageName}_yamlsource`,
            );
            const remaining = yamlIdentity(yamlUuid, 'lyo', packageName);
            respond({
                allocations: [
                    ownedAllocation('lyo__customers', yamlUuid, 'lyo', before),
                ],
                cached: [stagedExplore('lyo__customers', before)],
                staged: [deferred(remaining)],
            });

            const result = await allocate([remaining], {
                compileSourcesIndividually: true,
                refreshedSourceUuids: [yamlUuid],
            });

            expect(result.names).toEqual(['lyo__customers']);
            expect(insertedNames()).toEqual([]);
            expect(
                tracker.history.update.map((query) => query.bindings),
            ).toEqual([
                [remaining.uniqueId, packageName, 'lyo__customers-uuid'],
            ]);
        });

        test('keeps the saved plain name of the YAML source that compiled before the first source recovered', async () => {
            const first = yamlIdentity(primaryUuid, 'core', packageName);
            const before = yamlIdentity(yamlUuid, 'lyo', packageName);
            const after = yamlIdentity(
                yamlUuid,
                'lyo',
                `${packageName}_yamlsource`,
            );
            respond({
                sourceName: 'core',
                allocations: [
                    ownedAllocation('customers', yamlUuid, 'lyo', before),
                ],
                cached: [stagedExplore('customers', before)],
                staged: [first, after].map(deferred),
            });

            const result = await allocate([first, after], {
                compileSourcesIndividually: true,
            });

            expect(result.names).toEqual(['core__customers', 'customers']);
            expect(insertedNames()).toEqual(['core__customers']);
        });

        test.each([
            {
                flag: 'on',
                options: { standaloneYamlProjectName: packageName },
                name: 'core__customers',
            },
            { flag: 'off', options: {}, name: 'customers' },
        ])(
            'uses $name when only the first YAML source remains with the flag $flag',
            async ({ options, name }) => {
                const primaryYaml = yamlIdentity(
                    primaryUuid,
                    'core',
                    packageName,
                );
                respond({
                    sourceName: 'core',
                    sources: [],
                    allocations: [
                        ownedAllocation(
                            'core__customers',
                            'primary',
                            'core',
                            primaryYaml,
                        ),
                    ],
                    cached: [stagedExplore('core__customers', primaryYaml)],
                    staged: [standalone()],
                });

                const result = await allocate([], {
                    refreshedSourceUuids: [primaryUuid],
                    ...options,
                });

                expect(result.names).toEqual([name]);
            },
        );
    });

    test('gives the plain name back to a first source that is added back when its name record was kept', async () => {
        respond({
            allocations: [
                ownedAllocation(
                    'customers',
                    'primary',
                    'jaffle_core',
                    primaryCustomers,
                ),
                ownedAllocation(
                    'lyo__customers',
                    yamlUuid,
                    'lyo',
                    yamlCustomers,
                ),
            ],
            staged: [
                stagedExplore('customers', primaryCustomers),
                stagedExplore('lyo__customers', yamlCustomers),
            ],
        });

        const result = await allocate([primaryCustomers, yamlCustomers]);

        expect(result.names).toEqual(['customers', 'lyo__customers']);
        expect(
            tracker.history.insert
                .filter(table('explore_name_allocations'))
                .flatMap((query) => query.bindings),
        ).not.toContain('__reserved__');
    });

    test('names the owner of a plain name by the current name of the first source after a rename', async () => {
        respond({
            sourceName: 'jaffle_core',
            allocations: [
                ownedAllocation(
                    'customers',
                    'primary',
                    'dbt_project',
                    primaryCustomers,
                ),
            ],
            staged: [
                stagedExplore('customers', primaryCustomers),
                stagedExplore('customers', yamlCustomers),
            ],
        });

        const result = await allocate([primaryCustomers, yamlCustomers]);

        const yamlExplore = result.explores.find(
            (explore) => explore.name === 'lyo__customers',
        );
        expect(yamlExplore && !isExploreError(yamlExplore)).toBe(true);
        expect(result.warnings).toEqual([
            'Model "customers" (model.lightdash_yaml.customers) is assigned explore name "lyo__customers" because "customers" is owned by model "customers" from source "jaffle_core" (model.jaffle_shop.customers).',
        ]);
        expect(
            (yamlExplore as Explore).warnings?.map(({ type }) => type),
        ).toEqual([InlineErrorType.EXPLORE_NAME_COLLISION]);
    });
    describe('a source added again after a plain deploy to the first source', () => {
        const firstOrders = {
            ...identity(primaryUuid, 'jaffle_core', 'jaffle_shop'),
            uniqueId: 'model.jaffle_shop.orders',
            modelName: 'orders',
        };
        const addedOrders = {
            ...identity(yamlUuid, 'lyo', 'lightdash_yaml'),
            uniqueId: 'model.lightdash_yaml.orders',
            modelName: 'orders',
        };
        const staged = (model: DbtExploreIdentity) =>
            stagedExplore(
                getDeferredExploreName({
                    unique_id: model.uniqueId,
                    lightdash_source_uuid: model.sourceUuid ?? undefined,
                }),
                model,
            );

        test('keeps the saved plain names of the first source', async () => {
            respond({
                allocations: [
                    ownedAllocation(
                        'customers',
                        'primary',
                        'jaffle_core',
                        primaryCustomers,
                    ),
                ],
                staged: [primaryCustomers, yamlCustomers].map(staged),
            });

            const result = await allocate([primaryCustomers, yamlCustomers]);

            expect(result.names).toEqual(['customers', 'lyo__customers']);
            expect(insertedNames()).toEqual(['lyo__customers']);
        });

        test('takes the plain name from a model that has no saved name when the added source has a model with that name', async () => {
            respond({
                allocations: [
                    ownedAllocation(
                        'customers',
                        'primary',
                        'jaffle_core',
                        primaryCustomers,
                    ),
                ],
                staged: [primaryCustomers, firstOrders, addedOrders].map(
                    staged,
                ),
            });

            const result = await allocate([
                primaryCustomers,
                firstOrders,
                addedOrders,
            ]);

            expect(result.names).toEqual([
                'customers',
                'jaffle_core__orders',
                'lyo__orders',
            ]);
        });
    });
    describe('a source that was alone on its connection', () => {
        const pairA = identity(primaryUuid, 'pair2_a', 'xt9_pair2_a');
        const pairB = identity(yamlUuid, 'pair2_b', 'xt9_pair2_b');
        const pairSources = [
            { project_dbt_source_uuid: yamlUuid, name: 'pair2_b' },
        ];
        const staged = (model: DbtExploreIdentity) =>
            stagedExplore(
                getDeferredExploreName({
                    unique_id: model.uniqueId,
                    lightdash_source_uuid: model.sourceUuid ?? undefined,
                }),
                model,
            );

        test('gives a new qualified name the source name', async () => {
            respond({
                sourceName: 'pair2_a',
                sources: pairSources,
                allocations: [
                    ownedAllocation('customers', 'primary', 'pair2_a', pairA),
                ],
                staged: [pairA, pairB].map(staged),
            });

            const result = await allocate([pairA, pairB]);

            expect(result.names).toEqual(['customers', 'pair2_b__customers']);
            expect(insertedNames()).toEqual(['pair2_b__customers']);
        });

        test('names the explore allocated to a cross-connection join target', async () => {
            const [joining, target] = [pairA, pairB].map(staged);
            joining.warnings = [
                {
                    type: InlineErrorType.MISSING_TABLE,
                    message: `Join "customers" was skipped: model "${target.name}" is on connection "Reporting", and this explore runs on connection "Main". Joins across connections are not supported.`,
                },
            ];
            respond({
                sourceName: 'pair2_a',
                sources: pairSources,
                allocations: [],
                staged: [joining, target],
            });

            const result = await allocate([pairA, pairB], {
                compileSourcesIndividually: true,
            });

            expect(result.names).toContain('pair2_b__customers');
            expect(result.explores[0]).toMatchObject({
                warnings: expect.arrayContaining([
                    {
                        type: InlineErrorType.MISSING_TABLE,
                        message:
                            'Join "customers" was skipped: model "pair2_b__customers" is on connection "Reporting", and this explore runs on connection "Main". Joins across connections are not supported.',
                    },
                ]),
            });
        });

        test('keeps a saved qualified name that uses the dbt package name', async () => {
            respond({
                sourceName: 'pair2_a',
                sources: pairSources,
                allocations: [
                    ownedAllocation('customers', 'primary', 'pair2_a', pairA),
                    ownedAllocation(
                        'xt9_pair2_b__customers',
                        yamlUuid,
                        null,
                        pairB,
                    ),
                ],
                staged: [pairA, pairB].map(staged),
            });

            const result = await allocate([pairA, pairB]);

            expect(result.names).toEqual([
                'customers',
                'xt9_pair2_b__customers',
            ]);
            expect(insertedNames()).toEqual([]);
        });

        test('gives a new qualified name the dbt package name when the model has no source name', async () => {
            const pairBWithoutSourceName = { ...pairB, sourceName: null };
            respond({
                sourceName: 'pair2_a',
                sources: pairSources,
                allocations: [
                    ownedAllocation('customers', 'primary', 'pair2_a', pairA),
                ],
                staged: [pairA, pairBWithoutSourceName].map(staged),
            });

            const result = await allocate([pairA, pairBWithoutSourceName]);

            expect(result.names).toEqual([
                'customers',
                'xt9_pair2_b__customers',
            ]);
        });
    });

    describe('a model whose qualified name another source holds', () => {
        const zzUuid = 'zz-source';
        const cliUuid = 'cli-source';
        const zzCustomers = identity(zzUuid, 'zz', 'zz_models');
        const zzJoiner: DbtExploreIdentity = {
            sourceUuid: zzUuid,
            sourceName: 'zz',
            packageName: 'zz_models',
            uniqueId: 'model.zz_models.joiner',
            modelName: 'joiner',
        };
        const cliHolder: DbtExploreIdentity = {
            sourceUuid: cliUuid,
            sourceName: 'cli_b',
            packageName: 'cli_models',
            uniqueId: 'model.cli_models.zz__customers',
            modelName: 'zz__customers',
        };
        const joinerExplore = (): Explore => {
            const joiner = stagedExplore('joiner', zzJoiner);
            return {
                ...joiner,
                label: 'Joiner',
                tables: {
                    joiner: {
                        ...joiner.tables.joiner,
                        label: 'Joiner',
                        originalName: 'joiner',
                    },
                    customers: stagedExplore('customers', zzCustomers).tables
                        .customers,
                },
            };
        };
        const refreshZz = (naming: Partial<ExploreNaming>) => {
            respond({
                sources: [
                    { project_dbt_source_uuid: zzUuid, name: 'zz' },
                    { project_dbt_source_uuid: cliUuid, name: 'cli_b' },
                ],
                allocations: [
                    ownedAllocation(
                        'customers',
                        'primary',
                        'jaffle_core',
                        primaryCustomers,
                    ),
                    ownedAllocation(
                        'zz__customers',
                        cliUuid,
                        'cli_b',
                        cliHolder,
                    ),
                ],
                staged: [
                    stagedExplore('customers', zzCustomers),
                    joinerExplore(),
                ],
            });
            return allocate([zzCustomers, zzJoiner], {
                refreshedSourceUuids: [zzUuid],
                ...naming,
            });
        };
        const errorExplores = (explores: (Explore | ExploreError)[]) =>
            explores.filter(isExploreError);

        test('gives both error explores the source that produced them', async () => {
            const result = await refreshZz({
                compileSourcesIndividually: true,
            });

            expect(
                errorExplores(result.explores).map((explore) => [
                    explore.name,
                    (explore as ExploreError & { dbtSourceUuid?: string })
                        .dbtSourceUuid,
                ]),
            ).toEqual([
                ['zz__customers__conflict', zzUuid],
                ['joiner', zzUuid],
            ]);
        });

        test('tells the user to refresh, because Lightdash pulls the source', async () => {
            const result = await refreshZz({
                compileSourcesIndividually: true,
            });

            expect(
                errorExplores(result.explores).map(
                    (explore) => explore.errors[0].message,
                ),
            ).toEqual([
                'Model "customers" (model.zz_models.customers) cannot use explore name "zz__customers" because it is owned by model "zz__customers" from source "cli_b" (model.cli_models.zz__customers). Rename the source, package or model, then refresh the project.',
                'Model "customers" (model.zz_models.customers) cannot use explore name "zz__customers" because it is owned by model "zz__customers" from source "cli_b" (model.cli_models.zz__customers). Rename the source, package or model, then refresh the project.',
            ]);
        });

        test('keeps the error explores and their text as before with the flag off', async () => {
            const result = await refreshZz({});

            expect(errorExplores(result.explores)).toEqual([
                expect.not.objectContaining({
                    dbtSourceUuid: expect.anything(),
                }),
                expect.not.objectContaining({
                    dbtSourceUuid: expect.anything(),
                }),
            ]);
            expect(
                errorExplores(result.explores).map(
                    (explore) => explore.errors[0].message,
                ),
            ).toEqual([
                'Model "customers" (model.zz_models.customers) cannot use explore name "zz__customers" because it is owned by model "zz__customers" from source "cli_b" (model.cli_models.zz__customers). Rename the source, package or model and deploy again.',
                'Model "customers" (model.zz_models.customers) cannot use explore name "zz__customers" because it is owned by model "zz__customers" from source "cli_b" (model.cli_models.zz__customers). Rename the source, package or model and deploy again.',
            ]);
        });
    });

    describe('a plain name whose owner stops publishing the model', () => {
        const crmUuid = 'crm-source';
        const erpUuid = 'erp-source';
        const crmCustomers = identity(crmUuid, 'crm', 'crm_models');
        const erpCustomers = identity(erpUuid, 'erp', 'erp_models');
        const projectSources = [
            { project_dbt_source_uuid: crmUuid, name: 'crm' },
            { project_dbt_source_uuid: erpUuid, name: 'erp' },
        ];
        const refresh = (allocations: object[]) => {
            respond({
                sources: projectSources,
                allocations,
                staged: [
                    stagedExplore(
                        getDeferredExploreName({
                            unique_id: erpCustomers.uniqueId,
                            lightdash_source_uuid: erpUuid,
                        }),
                        erpCustomers,
                    ),
                ],
            });
            return allocate([erpCustomers], {
                compileSourcesIndividually: true,
                refreshedSourceUuids: [primaryUuid, crmUuid, erpUuid],
            });
        };
        const plan = (allocations: ReturnType<typeof ownedAllocation>[]) => {
            const input = {
                primarySourceUuid: primaryUuid,
                sources: projectSources.map((source) => ({
                    projectDbtSourceUuid: source.project_dbt_source_uuid,
                    name: source.name,
                })),
                allocations,
                cachedExplores: [],
            };
            return {
                owners: Object.fromEntries(planPlainExploreNameOwners(input)),
                prefixed: Object.fromEntries(planPrefixedExploreNames(input)),
            };
        };
        const erpAllocation = ownedAllocation(
            'erp__customers',
            erpUuid,
            'erp',
            erpCustomers,
        );

        test('removes the plain name of the owner at the first refresh and keeps the prefixed name of the other source at every refresh', async () => {
            const firstRefresh = await refresh([
                ownedAllocation('customers', crmUuid, 'crm', crmCustomers),
                erpAllocation,
            ]);
            const deletedNames = tracker.history.delete
                .filter(table('explore_name_allocations'))
                .flatMap((query) => query.bindings);
            tracker.reset();
            const secondRefresh = await refresh([erpAllocation]);

            expect(firstRefresh.names).toEqual(['erp__customers']);
            expect(deletedNames).toContain('customers');
            expect(secondRefresh.names).toEqual(['erp__customers']);
            expect(insertedNames()).toEqual([]);
            expect(plan([erpAllocation])).toEqual({
                owners: {},
                prefixed: {
                    customers: [
                        { sourceUuid: erpUuid, exploreName: 'erp__customers' },
                    ],
                },
            });
        });
    });

    describe('a source whose name an explore name cannot hold', () => {
        const savedCustomers = ownedAllocation(
            'customers',
            'primary',
            'jaffle_core',
            primaryCustomers,
        );
        const sourceCustomers = (uuid: string, name: string) =>
            identity(uuid, name, `${uuid}_models`);
        const refresh = (
            sources: { uuid: string; name: string }[],
            naming: Partial<ExploreNaming>,
            allocations: object[] = [savedCustomers],
        ) => {
            const models = sources.map(({ uuid, name }) =>
                sourceCustomers(uuid, name),
            );
            respond({
                sources: sources.map(({ uuid, name }) => ({
                    project_dbt_source_uuid: uuid,
                    name,
                })),
                allocations,
                staged: models.map((model) =>
                    stagedExplore(
                        getDeferredExploreName({
                            unique_id: model.uniqueId,
                            lightdash_source_uuid:
                                model.sourceUuid ?? undefined,
                        }),
                        model,
                    ),
                ),
            });
            return allocate(models, {
                refreshedSourceUuids: sources.map(({ uuid }) => uuid),
                ...naming,
            });
        };

        test('gives the explore a name with only letters, numbers, underscores and hyphens', async () => {
            const result = await refresh(
                [{ uuid: 'repository-source', name: 'fixture/repository' }],
                { compileSourcesIndividually: true },
            );

            expect(result.names).toEqual(['fixture_repository__customers']);
            expect(insertedNames()).toEqual(['fixture_repository__customers']);
        });

        test('keeps the hyphen in the name of a source', async () => {
            const result = await refresh(
                [{ uuid: 'mart-source', name: 'data-mart' }],
                { compileSourcesIndividually: true },
            );

            expect(result.names).toEqual(['data-mart__customers']);
        });

        test('gives two sources with the same name after the change two different names', async () => {
            const result = await refresh(
                [
                    { uuid: 'repository-source', name: 'fixture/repository' },
                    { uuid: 'underscore-source', name: 'fixture_repository' },
                    { uuid: 'space-source', name: 'fixture repository' },
                ],
                { compileSourcesIndividually: true },
            );

            expect(result.explores.filter(isExploreError)).toEqual([]);
            expect([...result.names].sort()).toEqual([
                'fixture_repository_2__customers',
                'fixture_repository_3__customers',
                'fixture_repository__customers',
            ]);
            expect(
                Object.fromEntries(
                    result.explores.map((explore) => [
                        explore.name,
                        (explore as Explore).tables[explore.name]
                            ?.dbtSourceName,
                    ]),
                ),
            ).toEqual({
                fixture_repository__customers: 'fixture_repository',
                fixture_repository_2__customers: 'fixture repository',
                fixture_repository_3__customers: 'fixture/repository',
            });
        });

        test('keeps a saved explore name at the next refresh', async () => {
            const repository = sourceCustomers(
                'repository-source',
                'fixture/repository',
            );
            const result = await refresh(
                [{ uuid: 'repository-source', name: 'fixture/repository' }],
                { compileSourcesIndividually: true },
                [
                    savedCustomers,
                    ownedAllocation(
                        'fixture/repository__customers',
                        'repository-source',
                        'fixture/repository',
                        repository,
                    ),
                ],
            );

            expect(result.names).toEqual(['fixture/repository__customers']);
            expect(insertedNames()).toEqual([]);
        });

        test('keeps the name with the source name as it is with the flag off', async () => {
            const result = await refresh(
                [{ uuid: 'repository-source', name: 'fixture/repository' }],
                {},
            );

            expect(result.names).toEqual(['fixture/repository__customers']);
        });
    });
});
