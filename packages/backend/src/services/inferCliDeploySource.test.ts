import {
    ConflictError,
    InlineErrorType,
    WarehouseTypes,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { inferCliDeploySource } from './inferCliDeploySource';
import { validExplore } from './ProjectService/ProjectService.mock';

const explore = (
    name: string,
    sourceUuid?: string,
    packageName = 'analytics',
): Explore => ({
    ...validExplore,
    name,
    baseTable: name,
    tables: {
        [name]: {
            ...validExplore.tables.a,
            name,
            dbtPackageName: packageName,
            database: 'warehouse',
            ...(sourceUuid ? { dbtSourceUuid: sourceUuid } : {}),
        },
    },
});

const setup = () => {
    const models = {
        projectModel: {
            getDbtSourceIdentity: vi.fn().mockResolvedValue({
                dbtSourceUuid: 'primary',
                dbtSourceName: 'Core models',
            }),
            getLegacyPrimaryExploreNames: vi.fn(async () => [] as string[]),
            getAllExploresFromCache: vi
                .fn()
                .mockResolvedValue({ orders: explore('orders', 'primary') }),
            getWarehouseCredentialsForBinding: vi.fn().mockResolvedValue({
                type: WarehouseTypes.POSTGRES,
                dbname: 'warehouse',
            }),
            getPrimaryDbtSourceBinding: vi
                .fn()
                .mockResolvedValue(null as string | null),
        },
        projectDbtSourcesModel: {
            getSourcesWithBindings: vi.fn().mockResolvedValue([
                {
                    projectDbtSourceUuid: 'extra',
                    name: 'Replica models',
                    warehouseConnectionUuid: null,
                    warehouseLocation: { database: 'other', schema: null },
                },
            ]),
        },
        dbtSourceRefCatalogModel: {
            getProjectNames: vi.fn().mockResolvedValue([]),
        },
        warehouseConnectionModel: {
            getProject: vi.fn(),
            getCredentials: vi.fn(),
        },
    };
    const args = {
        projectUuid: 'project',
        explores: [explore('orders')],
        dbtModelNames: undefined as string[] | undefined,
        cliDeploy: {
            sourceUuid: null as string | null,
            target: null,
        },
    };
    return { models, args };
};

const expectedMessage = (
    reason: string,
) => `This deploy was not saved and nothing in the project changed.
The project has several dbt sources and Lightdash could not tell which one these explores belong to: ${reason}.

To fix it, make sure each dbt project has a distinct name in its dbt_project.yml, and that the repository you are deploying from is added as a dbt source in the project settings. If the sources show no dbt project name yet, refresh the project in Lightdash, then deploy again.

Sources in this project: Core models, Replica models.`;

test('reports the package match and accepts matching qualified model names', async () => {
    const { models, args } = setup();
    args.dbtModelNames = ['orders', 'analytics__orders'];
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
        method: 'package_match',
        droppedExploreCount: 0,
    });
});

test('rejects a fresh multi-source project without trusting a source label as a dbt project name', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({});
    models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
        {
            projectDbtSourceUuid: 'extra',
            name: 'analytics',
            warehouseConnectionUuid: null,
            warehouseLocation: { database: 'other', schema: null },
        },
    ]);

    await expect(inferCliDeploySource(models, args)).rejects.toMatchObject({
        statusCode: 409,
        message: expectedMessage(
            'no source in this project provides the dbt project analytics',
        ).replace('Replica models', 'analytics'),
    });
});

test.each([8, 9])(
    'requires at least nine of ten names for overlap (%s matches)',
    async (matches) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue(
            Object.fromEntries([
                ...Array.from({ length: matches }, (_, i) => [
                    `model_${i}`,
                    explore(`model_${i}`, 'primary'),
                ]),
                ['extra_model', explore('extra_model', 'extra')],
            ]),
        );
        models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
            {
                projectDbtSourceUuid: 'extra',
                name: 'Replica models',
                warehouseConnectionUuid: null,
                warehouseLocation: { database: 'warehouse', schema: null },
            },
        ]);
        args.explores = Array.from({ length: 10 }, (_, i) =>
            explore(`model_${i}`),
        );
        if (matches === 9) {
            await expect(
                inferCliDeploySource(models, args),
            ).resolves.toMatchObject({
                sourceUuid: 'primary',
                method: 'overlap_tiebreak',
            });
        } else {
            await expect(
                inferCliDeploySource(models, args),
            ).rejects.toBeInstanceOf(ConflictError);
        }
    },
);

test('uses the bound warehouse credentials to break a package tie', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        primary: explore('old', 'primary'),
        extra: explore('extra', 'extra'),
    });
    models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
        {
            projectDbtSourceUuid: 'extra',
            name: 'Replica models',
            warehouseConnectionUuid: 'connection',
            warehouseLocation: { database: null, schema: null },
        },
    ]);
    models.warehouseConnectionModel.getCredentials.mockResolvedValue({
        type: WarehouseTypes.POSTGRES,
        dbname: 'extra_warehouse',
    });
    args.explores = [explore('new_model')];
    args.explores[0].tables.new_model.database = 'extra_warehouse';
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'extra',
        method: 'database_tiebreak',
    });
});

test('does not use joined table packages as source evidence', async () => {
    const { models, args } = setup();
    args.explores[0].tables.joined = explore(
        'joined',
        undefined,
        'finance',
    ).tables.joined;
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
        method: 'package_match',
    });
});

test('passes an installed-package collision to the locked name allocator', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        primary: explore('orders', 'primary'),
        extra: explore('shared_name', 'extra', 'finance'),
    });
    args.explores.push(explore('shared_name', undefined, 'dbt_utils'));
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
        explores: args.explores,
    });
});

test('drops a tableless upstream error by its cached name', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        primary: explore('orders', 'primary'),
        extra: explore('upstream', 'extra', 'finance'),
    });
    const result = await inferCliDeploySource(models, {
        ...args,
        explores: [
            ...args.explores,
            { name: 'upstream', label: 'upstream', errors: [] },
        ],
    });
    expect(result.explores).toEqual(args.explores);
    expect(result.droppedExploreCount).toBe(1);
});

test('does not trust source identities supplied by the upload', async () => {
    const { models, args } = setup();
    args.explores = [explore('orders', 'extra')];
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
    });
});

test('includes catalog project names even when only an installed package is cached', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        dependency: explore('spine', 'primary', 'dbt_utils'),
    });
    models.dbtSourceRefCatalogModel.getProjectNames.mockResolvedValue([
        { dbt_source_uuid: 'primary', project_name: 'analytics' },
    ]);
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
    });
});

test.each([
    {
        kind: 'missing-project-name',
        reason: 'the uploaded explores carry no dbt project name; update the Lightdash CLI',
    },
    {
        kind: 'unmapped',
        reason: 'no source in this project provides the dbt project unknown',
    },
    {
        kind: 'mixed',
        reason: 'the upload contains models from several sources (analytics, finance)',
    },
    {
        kind: 'contradictory-model-list',
        reason: 'the explores and the model list disagree; run the deploy again',
    },
    {
        kind: 'unknown-cache',
        reason: 'the saved explores do not identify their dbt source; refresh the project in Lightdash',
    },
    {
        kind: 'empty',
        reason: 'the upload contains no explores; compile the dbt project and deploy again',
    },
    {
        kind: 'errors-only',
        reason: 'none of the uploaded explores compiled successfully; fix the compile errors and deploy again',
    },
])(
    'explains $kind and lists the source names without source-flag hints',
    async ({ kind, reason }) => {
        const { models, args } = setup();
        if (kind === 'missing-project-name')
            delete args.explores[0].tables.orders.dbtPackageName;
        if (kind === 'unmapped')
            args.explores[0].tables.orders.dbtPackageName = 'unknown';
        if (kind === 'mixed') {
            models.projectModel.getAllExploresFromCache.mockResolvedValue({
                orders: explore('orders', 'primary'),
                extra: explore('payments', 'extra', 'finance'),
            });
            args.explores.push(explore('payments', undefined, 'finance'));
        }
        if (kind === 'contradictory-model-list')
            args.dbtModelNames = ['other__orders'];
        if (kind === 'unknown-cache')
            models.projectModel.getAllExploresFromCache.mockResolvedValue({
                legacy: explore('legacy'),
            });
        if (kind === 'empty') args.explores = [];
        const upload =
            kind === 'errors-only'
                ? {
                      ...args,
                      explores: [
                          { name: 'orders', label: 'Orders', errors: [] },
                      ],
                  }
                : args;
        const rejected = await inferCliDeploySource(models, upload).catch(
            (error: Error) => error,
        );
        expect(rejected).toMatchObject({
            statusCode: 409,
            message: expectedMessage(reason),
        });
        expect((rejected as Error).message).not.toContain('--source');
        expect((rejected as Error).message).not.toContain('set-source');
    },
);

test.each([null, 'warehouse', 'unmatched_database'])(
    'names both duplicate sources and explains the target database %s',
    async (database) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            primary: explore('old_primary', 'primary'),
            extra: explore('old_extra', 'extra'),
        });
        models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
            {
                projectDbtSourceUuid: 'extra',
                name: 'Replica models',
                warehouseConnectionUuid: null,
                warehouseLocation: { database: 'warehouse', schema: null },
            },
        ]);
        const upload = explore('new_model');
        upload.tables.new_model.database = database ?? 'warehouse';
        const reason = `sources Core models and Replica models both provide analytics, and ${database ? `the dbt target database ${database} does not pick one` : 'the deploy did not send a dbt target database'}`;
        await expect(
            inferCliDeploySource(models, {
                ...args,
                explores: [upload],
                cliDeploy: {
                    sourceUuid: null,
                    target: database ? { database } : null,
                },
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(reason),
        });
    },
);

test.each([false, true])(
    'explains contradictory databases with target %s',
    async (withTarget) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            primary: explore('old_primary', 'primary'),
            extra: explore('old_extra', 'extra'),
        });
        const upload = explore('new_model');
        upload.tables.new_model.database = 'other_database';
        const reason = withTarget
            ? 'the explores and the dbt target name different databases; run the deploy again'
            : 'the uploaded explores name several databases; run the deploy again';
        await expect(
            inferCliDeploySource(models, {
                ...args,
                explores: withTarget
                    ? [upload]
                    : [upload, explore('another_model')],
                cliDeploy: {
                    sourceUuid: null,
                    target: withTarget ? { database: 'warehouse' } : null,
                },
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(reason),
        });
    },
);

test.each([false, true])(
    'checks an explicit source against inference with legacy error %s',
    async (legacyError) => {
        const { models, args } = setup();
        if (legacyError)
            models.projectModel.getAllExploresFromCache.mockResolvedValue({
                orders: explore('orders', 'primary'),
                legacy: {
                    name: 'legacy_error',
                    label: 'Legacy error',
                    errors: [],
                },
            });
        const rejected = await inferCliDeploySource(models, {
            ...args,
            cliDeploy: { sourceUuid: 'extra', target: null },
        }).catch((error: Error) => error);
        expect(rejected).toMatchObject({
            statusCode: 409,
            message: expectedMessage(
                'the deploy named source Replica models, but the uploaded explores belong to source Core models',
            ),
        });
        expect((rejected as Error).message).not.toContain('--source');
        expect((rejected as Error).message).not.toContain('set-source');
    },
);

test('accepts an explicit source when it matches the inference', async () => {
    const { models, args } = setup();
    await expect(
        inferCliDeploySource(models, {
            ...args,
            cliDeploy: { sourceUuid: 'primary', target: null },
        }),
    ).resolves.toMatchObject({
        sourceUuid: 'primary',
        method: 'package_match',
    });
});

test.each(['missing-package', 'unmapped', 'mixed', 'model-list', 'ambiguous'])(
    'uses the explicit source when inference is %s and drops foreign models',
    async (kind) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders', 'primary'),
            payments: explore(
                'payments',
                'extra',
                kind === 'ambiguous' ? 'analytics' : 'finance',
            ),
        });
        if (kind === 'ambiguous') {
            models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue(
                [
                    {
                        projectDbtSourceUuid: 'extra',
                        name: 'Replica models',
                        warehouseConnectionUuid: null,
                        warehouseLocation: {
                            database: 'warehouse',
                            schema: null,
                        },
                    },
                ],
            );
        }
        const upload = explore(kind === 'ambiguous' ? 'new_model' : 'orders');
        if (kind === 'missing-package')
            delete upload.tables[upload.name].dbtPackageName;
        if (kind === 'unmapped')
            upload.tables[upload.name].dbtPackageName = 'unknown';
        const result = await inferCliDeploySource(models, {
            ...args,
            explores: [
                upload,
                kind === 'mixed'
                    ? explore('payments', undefined, 'finance')
                    : {
                          ...explore('payments', undefined, 'finance'),
                          errors: [],
                      },
            ],
            dbtModelNames:
                kind === 'model-list' ? ['other__orders'] : undefined,
            cliDeploy: { sourceUuid: 'primary', target: null },
        });
        expect(result).toMatchObject({
            sourceUuid: 'primary',
            method: 'explicit',
            droppedExploreCount: 1,
        });
        expect(result.explores).toEqual([upload]);
    },
);

test('rejects an invalid explicit source before trying inference', async () => {
    const { models, args } = setup();
    await expect(
        inferCliDeploySource(models, {
            ...args,
            cliDeploy: { sourceUuid: 'unrelated', target: null },
        }),
    ).rejects.toMatchObject({
        statusCode: 400,
        message: 'The selected dbt source does not belong to this project.',
    });
    expect(models.projectModel.getAllExploresFromCache).not.toHaveBeenCalled();
});

test('does not clear an explicit source when all uploaded models belong elsewhere', async () => {
    const { models, args } = setup();
    const rejected = await inferCliDeploySource(models, {
        ...args,
        dbtModelNames: ['other__orders'],
        cliDeploy: { sourceUuid: 'extra', target: null },
    }).catch((error: Error) => error);
    expect(rejected).toMatchObject({
        statusCode: 409,
        message: expectedMessage(
            'the upload contains no models for source Replica models',
        ),
    });
    expect((rejected as Error).message).not.toContain('--source');
    expect((rejected as Error).message).not.toContain('set-source');
});

test.each([null, 'primary'])(
    'passes cross-source names to the locked allocator with explicit source %s',
    async (sourceUuid) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            primary: explore('orders', 'primary'),
            first: explore('payments', 'extra', 'finance'),
            second: explore('refunds', 'extra', 'finance'),
        });
        await expect(
            inferCliDeploySource(models, {
                ...args,
                cliDeploy: { sourceUuid, target: null },
                explores: [
                    ...args.explores,
                    explore('refunds', undefined, 'dbt_utils'),
                    explore('payments', undefined, 'dbt_utils'),
                ],
            }),
        ).resolves.toMatchObject({
            sourceUuid: 'primary',
            droppedExploreCount: 0,
        });
    },
);

test('keeps an unstamped legacy error when an explicit source is accepted', async () => {
    const { models, args } = setup();
    const legacyError = {
        name: 'legacy_error',
        label: 'Legacy error',
        errors: [],
    };
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        orders: explore('orders', 'primary'),
        legacy: legacyError,
    });
    const upload = [...args.explores, legacyError];
    await expect(
        inferCliDeploySource(models, {
            ...args,
            explores: upload,
            cliDeploy: { sourceUuid: 'primary', target: null },
        }),
    ).resolves.toMatchObject({ explores: upload, droppedExploreCount: 0 });
});

test.each([null, 'primary'])(
    'keeps installed-package models when the root package is mapped with source %s',
    async (sourceUuid) => {
        const { models, args } = setup();
        const upload = [
            ...args.explores,
            explore('date_spine', undefined, 'dbt_utils'),
        ];
        await expect(
            inferCliDeploySource(models, {
                ...args,
                explores: upload,
                cliDeploy: { sourceUuid, target: null },
            }),
        ).resolves.toMatchObject({
            sourceUuid: 'primary',
            explores: upload,
            droppedExploreCount: 0,
        });
    },
);

test.each([null, 'primary'])(
    'asks for a refresh for legacy successful cached rows (explicit %s)',
    async (sourceUuid) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders'),
        });
        await expect(
            inferCliDeploySource(models, {
                ...args,
                cliDeploy: { sourceUuid, target: null },
            }),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(
                'the saved explores do not identify their dbt source; refresh the project in Lightdash',
            ),
        });
    },
);

test('uses server-verified legacy primary names as source evidence', async () => {
    const { models, args } = setup();
    models.projectModel.getAllExploresFromCache.mockResolvedValue({
        orders: explore('orders'),
    });
    models.projectModel.getLegacyPrimaryExploreNames.mockResolvedValue([
        'orders',
    ]);
    await expect(inferCliDeploySource(models, args)).resolves.toMatchObject({
        sourceUuid: 'primary',
        method: 'package_match',
    });
});

describe('a project whose models are only in its sources', () => {
    const modelSourcesMessage = (
        reason: string,
    ) => `This deploy was not saved and nothing in the project changed.
The project has several dbt sources and Lightdash could not tell which one these explores belong to: ${reason}.

This project has no dbt connection of its own, so each deploy must match one of its sources. To fix it, add the repository you deploy from as a source in the project settings: Lightdash then compiles it, and you do not need to deploy it. To keep deploying it with the Lightdash CLI, add a source that the Lightdash CLI deploys in the project settings, then deploy with --source <source name>. If the sources show no dbt project name yet, refresh the project in Lightdash, then deploy again.

Sources in this project: Replica models.`;

    test('lists only the sources that exist when no source matches', async () => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({});
        const loadCompileState = vi.fn(async () => 'model_sources' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: modelSourcesMessage(
                'no source in this project provides the dbt project analytics',
            ),
        });
    });

    test('keeps the project own CLI explores as a deploy target, like a CLI project with sources', async () => {
        const { models, args } = setup();
        const loadCompileState = vi.fn(async () => 'model_sources' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).resolves.toMatchObject({
            sourceUuid: 'primary',
            method: 'package_match',
        });
        expect(loadCompileState).not.toHaveBeenCalled();
    });

    test('keeps the old text for a CLI project with sources when the flag is off', async () => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({});
        const loadCompileState = vi.fn(async () => 'cli_only' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(
                'no source in this project provides the dbt project analytics',
            ),
        });
    });
});

describe('a source that the Lightdash CLI deploys', () => {
    const cliRow = {
        projectDbtSourceUuid: 'marketing-cli',
        name: 'marketing_cli',
        warehouseConnectionUuid: null,
        warehouseLocation: { database: null, schema: null },
        dbtConnection: { type: 'none' },
    };
    const pulledRow = {
        projectDbtSourceUuid: 'extra',
        name: 'Replica models',
        warehouseConnectionUuid: null,
        warehouseLocation: { database: 'other', schema: null },
    };
    const withCliRow = () => {
        const { models, args } = setup();
        models.projectDbtSourcesModel.getSourcesWithBindings.mockResolvedValue([
            pulledRow,
            cliRow,
        ]);
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders', 'extra'),
        });
        args.explores = [explore('campaigns', undefined, 'marketing')];
        return { models, args };
    };

    test('takes the first deploy when it names the CLI source', async () => {
        const { models, args } = withCliRow();

        await expect(
            inferCliDeploySource(models, {
                ...args,
                cliDeploy: { sourceUuid: 'marketing-cli', target: null },
            }),
        ).resolves.toMatchObject({
            sourceUuid: 'marketing-cli',
            method: 'explicit',
            droppedExploreCount: 0,
        });
    });

    test('finds the CLI source from its saved explores when a later deploy names no source', async () => {
        const { models, args } = withCliRow();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders', 'extra'),
            campaigns: explore('campaigns', 'marketing-cli', 'marketing'),
        });

        await expect(inferCliDeploySource(models, args)).resolves.toMatchObject(
            {
                sourceUuid: 'marketing-cli',
                method: 'package_match',
            },
        );
    });

    test('refuses a first deploy that names no source, and says how to add a CLI source', async () => {
        const { models, args } = withCliRow();
        const loadCompileState = vi.fn(async () => 'model_sources' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expect.stringContaining(
                'add a source that the Lightdash CLI deploys in the project settings, then deploy with --source <source name>',
            ),
        });
    });

    const cliSourcesAdvice =
        'To deploy to a source that the Lightdash CLI deploys, run "lightdash deploy --source <source name>". Sources that the Lightdash CLI deploys: marketing_cli.';

    test('names the CLI sources when it refuses a deploy while the project has its own dbt connection', async () => {
        const { models, args } = withCliRow();
        const loadCompileState = vi.fn(
            async () => 'project_connection' as const,
        );
        const isIndividualDbtSourceCompileEnabled = vi.fn(async () => true);

        await expect(
            inferCliDeploySource(
                {
                    ...models,
                    loadCompileState,
                    isIndividualDbtSourceCompileEnabled,
                },
                args,
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: `This deploy was not saved and nothing in the project changed.
The project has several dbt sources and Lightdash could not tell which one these explores belong to: no source in this project provides the dbt project marketing.

To fix it, make sure each dbt project has a distinct name in its dbt_project.yml, and that the repository you are deploying from is added as a dbt source in the project settings. If the sources show no dbt project name yet, refresh the project in Lightdash, then deploy again.

${cliSourcesAdvice}

Sources in this project: Core models, Replica models, marketing_cli.`,
        });
    });

    test('names the CLI sources when it refuses a deploy to a project whose models are only in its sources', async () => {
        const { models, args } = withCliRow();
        const loadCompileState = vi.fn(async () => 'model_sources' as const);
        const isIndividualDbtSourceCompileEnabled = vi.fn(async () => true);

        await expect(
            inferCliDeploySource(
                {
                    ...models,
                    loadCompileState,
                    isIndividualDbtSourceCompileEnabled,
                },
                args,
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expect.stringContaining(
                `then deploy again.\n\n${cliSourcesAdvice}\n\nSources in this project: Replica models, marketing_cli.`,
            ),
        });
    });

    test('keeps the old text for a CLI source row when the flag is off', async () => {
        const { models, args } = withCliRow();
        const loadCompileState = vi.fn(
            async () => 'project_connection' as const,
        );
        const isIndividualDbtSourceCompileEnabled = vi.fn(async () => false);

        await expect(
            inferCliDeploySource(
                {
                    ...models,
                    loadCompileState,
                    isIndividualDbtSourceCompileEnabled,
                },
                args,
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(
                'no source in this project provides the dbt project marketing',
            ).replace('Replica models.', 'Replica models, marketing_cli.'),
        });
    });
});

describe('a project whose first source was removed', () => {
    const withoutFirstSource = () => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            refunds: explore('refunds', 'extra', 'finance'),
        });
        args.explores = [explore('orders', undefined, 'unlisted')];
        args.cliDeploy = { sourceUuid: 'primary', target: null };
        return { models, args };
    };

    test('refuses a deploy that names the first source when no source provides its dbt project', async () => {
        const { models, args } = withoutFirstSource();
        const loadCompileState = vi.fn(async () => 'model_sources' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).rejects.toMatchObject({
            statusCode: 409,
            message: expect.stringContaining(
                'no source in this project provides the dbt project unlisted',
            ),
        });
    });

    test('keeps the deploy that names the first source while the project has its own dbt connection', async () => {
        const { models, args } = withoutFirstSource();
        const loadCompileState = vi.fn(
            async () => 'project_connection' as const,
        );

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).resolves.toMatchObject({ sourceUuid: 'primary', method: 'explicit' });
    });

    test('keeps the deploy that names the first source when the flag is off', async () => {
        const { models, args } = withoutFirstSource();
        const loadCompileState = vi.fn(async () => 'cli_only' as const);

        await expect(
            inferCliDeploySource({ ...models, loadCompileState }, args),
        ).resolves.toMatchObject({ sourceUuid: 'primary', method: 'explicit' });
    });
});

describe('a first source bound to another connection', () => {
    const tiedOnPackage = (individualDbtSourceCompile: boolean) => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            old: explore('old', 'primary'),
            extra: explore('extra', 'extra'),
        });
        models.projectModel.getPrimaryDbtSourceBinding.mockResolvedValue(
            'finance-connection',
        );
        models.warehouseConnectionModel.getProject.mockResolvedValue({
            projectUuid: 'project',
        });
        models.warehouseConnectionModel.getCredentials.mockResolvedValue({
            type: WarehouseTypes.POSTGRES,
            dbname: 'finance_db',
        });
        args.explores = [explore('new_model')];
        args.explores[0].tables.new_model.database = 'finance_db';
        return {
            models: {
                ...models,
                isIndividualDbtSourceCompileEnabled: vi
                    .fn()
                    .mockResolvedValue(individualDbtSourceCompile),
            },
            args,
        };
    };

    test('breaks a package tie with the database of the bound connection', async () => {
        const { models, args } = tiedOnPackage(true);

        await expect(inferCliDeploySource(models, args)).resolves.toMatchObject(
            { sourceUuid: 'primary', method: 'database_tiebreak' },
        );
        expect(
            models.warehouseConnectionModel.getCredentials,
        ).toHaveBeenCalledWith(
            { projectUuid: 'project' },
            'finance-connection',
        );
    });

    test('keeps the original connection database when the flag is off', async () => {
        const { models, args } = tiedOnPackage(false);

        await expect(inferCliDeploySource(models, args)).rejects.toMatchObject({
            statusCode: 409,
        });
        expect(
            models.warehouseConnectionModel.getCredentials,
        ).not.toHaveBeenCalled();
    });
});

describe("another source's name conflict", () => {
    const conflictExplore = (
        name: string,
        sourceUuid?: string,
    ): ExploreError & { dbtSourceUuid?: string } => ({
        name,
        label: name,
        errors: [
            {
                type: InlineErrorType.EXPLORE_NAME_COLLISION,
                message: 'Model "customers" cannot use explore name.',
            },
        ],
        ...(sourceUuid ? { dbtSourceUuid: sourceUuid } : {}),
    });

    test('takes a deploy that names no source when the conflict error explores carry their source', async () => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders', 'primary'),
            extra__customers__conflict: conflictExplore(
                'extra__customers__conflict',
                'extra',
            ),
            joiner: conflictExplore('joiner', 'extra'),
        });

        await expect(inferCliDeploySource(models, args)).resolves.toMatchObject(
            { sourceUuid: 'primary', method: 'package_match' },
        );
    });

    test('still refuses a deploy that names no source while saved conflict error explores carry no source', async () => {
        const { models, args } = setup();
        models.projectModel.getAllExploresFromCache.mockResolvedValue({
            orders: explore('orders', 'primary'),
            joiner: conflictExplore('joiner'),
        });

        await expect(inferCliDeploySource(models, args)).rejects.toMatchObject({
            statusCode: 409,
            message: expectedMessage(
                'the saved explores do not identify their dbt source; refresh the project in Lightdash',
            ),
        });
    });
});
