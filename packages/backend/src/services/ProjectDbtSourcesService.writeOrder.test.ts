import { Ability } from '@casl/ability';
import {
    AlreadyExistsError,
    DbtProjectType,
    EMPTY_WAREHOUSE_LOCATION,
    FeatureFlags,
    NotFoundError,
    PossibleAbilities,
    SessionUser,
    type DbtProjectConfig,
    type ProjectDbtSource,
} from '@lightdash/common';
import { fromSession } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import { type LightdashConfig } from '../config/parseConfig';
import { ProjectDbtSourcesService } from './ProjectDbtSourcesService';

const projectUuid = '11111111-1111-4111-8111-111111111111';
const primarySourceUuid = '33333333-3333-4333-8333-333333333333';
const marketingSourceUuid = '44444444-4444-4444-8444-444444444444';

const account = fromSession(
    {
        ...defaultSessionUser,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: ['view', 'update', 'manage'] },
        ]),
    } as SessionUser,
    'session-cookie',
);

const githubConnection = (repository: string): DbtProjectConfig => ({
    type: DbtProjectType.GITHUB,
    authorization_method: 'personal_access_token',
    personal_access_token: '',
    repository,
    branch: 'main',
    project_sub_path: '/',
});

type ProjectState = {
    dbtConnection: DbtProjectConfig;
    dbtSourceName: string;
    sources: ProjectDbtSource[];
    hasPrimaryExploreNameAllocations: boolean;
    nameOfRemovedFirstSource: string | null;
};

type Settled = { ok: true } | { ok: false; error: unknown };

const settle = (run: Promise<unknown>): Promise<Settled> =>
    run.then(
        () => ({ ok: true }),
        (error: unknown) => ({ ok: false, error }),
    );

const letOtherCallsRun = async (rounds = 10): Promise<void> => {
    if (rounds === 0) return;
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    await letOtherCallsRun(rounds - 1);
};

const marketingSource = (): ProjectDbtSource => ({
    projectDbtSourceUuid: marketingSourceUuid,
    projectUuid,
    name: 'marketing',
    isPrimary: false,
    precedence: 1,
    dbtConnection: githubConnection('acme/marketing'),
    warehouseLocation: EMPTY_WAREHOUSE_LOCATION,
    hasCredentialError: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
});

const createProject = ({
    individualDbtSourceCompile,
    initial,
}: {
    individualDbtSourceCompile: boolean;
    initial: Partial<ProjectState>;
}) => {
    const state: ProjectState = {
        dbtConnection: githubConnection('acme/primary'),
        dbtSourceName: 'dbt_project',
        sources: [],
        hasPrimaryExploreNameAllocations: false,
        nameOfRemovedFirstSource: null,
        ...initial,
    };
    let callCount = 0;
    let pauseAtCall = Number.POSITIVE_INFINITY;
    let markPaused: () => void = () => undefined;
    let resumePaused: () => void = () => undefined;
    const paused = new Promise<'paused'>((resolve) => {
        markPaused = () => resolve('paused');
    });
    const resumed = new Promise<void>((resolve) => {
        resumePaused = resolve;
    });
    const read = async <T>(value: () => T): Promise<T> => {
        callCount += 1;
        if (callCount === pauseAtCall) {
            pauseAtCall = Number.POSITIVE_INFINITY;
            markPaused();
            await resumed;
        }
        return structuredClone(value());
    };
    let lockTail: Promise<void> = Promise.resolve();
    const nameTaken = (name: string, exceptUuid?: string) =>
        state.sources.some(
            (source) =>
                source.name === name &&
                source.projectDbtSourceUuid !== exceptUuid,
        );

    const projectModel = {
        getSummary: () =>
            read(() => ({
                organizationUuid: 'org-uuid',
                projectUuid,
                name: 'Test project',
            })),
        get: () =>
            read(() => ({
                projectUuid,
                dbtConnection: state.dbtConnection,
                upstreamProjectUuid: undefined,
                warehouseConnection: undefined,
            })),
        getDbtConnectionType: () => read(() => state.dbtConnection.type),
        getDbtSourceIdentity: () =>
            read(() => ({
                dbtSourceUuid: primarySourceUuid,
                dbtSourceName: state.dbtSourceName,
            })),
        hasPrimaryExploreNameAllocations: () =>
            read(() => state.hasPrimaryExploreNameAllocations),
        updateDbtSourceName: (_project: string, name: string) =>
            read(() => {
                state.dbtSourceName = name;
            }),
        removeDbtSourceAndItsExplores: (
            _project: string,
            dbtSourceUuid: string,
            source: 'project' | 'additional',
        ) =>
            read(() => {
                if (source === 'project') {
                    state.dbtConnection = { type: DbtProjectType.NONE };
                    state.nameOfRemovedFirstSource = state.dbtSourceName;
                    state.hasPrimaryExploreNameAllocations = true;
                    return;
                }
                state.sources = state.sources.filter(
                    (row) => row.projectDbtSourceUuid !== dbtSourceUuid,
                );
            }),
        runInDbtSourceWriteLock: async <T>(
            _project: string,
            callback: () => Promise<T>,
        ): Promise<T> => {
            const previous = lockTail;
            let release: () => void = () => undefined;
            lockTail = new Promise<void>((resolve) => {
                release = resolve;
            });
            await previous;
            try {
                return await callback();
            } finally {
                release();
            }
        },
    };

    const projectDbtSourcesModel = {
        getSources: () => read(() => state.sources),
        hasSources: () => read(() => state.sources.length > 0),
        getSourcesWithBindings: () =>
            read(() =>
                state.sources.map((source) => ({
                    ...source,
                    warehouseConnectionUuid: null,
                })),
            ),
        getSource: (dbtSourceUuid: string) =>
            read(() => {
                const source = state.sources.find(
                    (row) => row.projectDbtSourceUuid === dbtSourceUuid,
                );
                if (!source)
                    throw new NotFoundError(
                        `Cannot find dbt source with id: ${dbtSourceUuid}`,
                    );
                return source;
            }),
        createSource: (
            _project: string,
            data: Pick<
                ProjectDbtSource,
                'name' | 'precedence' | 'dbtConnection' | 'warehouseLocation'
            >,
        ) =>
            read(() => {
                if (nameTaken(data.name))
                    throw new AlreadyExistsError(
                        `A dbt source named "${data.name}" already exists on this project`,
                    );
                const created: ProjectDbtSource = {
                    ...data,
                    projectDbtSourceUuid: `source-${state.sources.length + 1}`,
                    projectUuid,
                    isPrimary: false,
                    hasCredentialError: false,
                    createdAt: new Date(0),
                    updatedAt: new Date(0),
                };
                state.sources = [...state.sources, created];
                return created;
            }),
        updateSource: (dbtSourceUuid: string, data: { name?: string }) =>
            read(() => {
                const source = state.sources.find(
                    (row) => row.projectDbtSourceUuid === dbtSourceUuid,
                );
                if (!source)
                    throw new NotFoundError(
                        `Cannot find dbt source with id: ${dbtSourceUuid}`,
                    );
                if (
                    data.name !== undefined &&
                    nameTaken(data.name, dbtSourceUuid)
                )
                    throw new AlreadyExistsError(
                        `A dbt source named "${data.name}" already exists on this project`,
                    );
                if (data.name !== undefined) source.name = data.name;
                return source;
            }),
        deleteSource: (dbtSourceUuid: string) =>
            read(() => {
                state.sources = state.sources.filter(
                    (row) => row.projectDbtSourceUuid !== dbtSourceUuid,
                );
            }),
    };

    const service = new ProjectDbtSourcesService({
        lightdashConfig: {} as LightdashConfig,
        analytics: { track: vi.fn() } as never,
        getSchedulerClient: () => ({
            generateValidation: vi.fn(async () => 'validation-job'),
            indexCatalog: vi.fn(async () => 'catalog-job'),
        }),
        projectModel: projectModel as never,
        projectDbtSourcesModel: projectDbtSourcesModel as never,
        githubAppInstallationsModel: {
            findInstallationId: async () => undefined,
        } as never,
        featureFlagService: {
            get: async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled:
                    featureFlagId === FeatureFlags.IndividualDbtSourceCompile &&
                    individualDbtSourceCompile,
            }),
        },
    });

    return {
        state,
        service,
        pauseFirstCallAt: (call: number) => {
            pauseAtCall = call;
        },
        paused,
        resume: () => resumePaused(),
        giveDbtConnectionBack: async () => {
            state.dbtConnection = githubConnection('acme/primary');
        },
    };
};

type Project = ReturnType<typeof createProject>;

type Interleaving = {
    pausedAtCall: number;
    state: ProjectState;
    first: Settled;
    second: Settled;
};

type Calls = {
    setUp: () => Project;
    first: (project: Project) => Promise<unknown>;
    second: (project: Project) => Promise<unknown>;
};

const runSecondInsideFirst = async (
    { setUp, first, second }: Calls,
    pausedAtCall = 1,
): Promise<Interleaving[]> => {
    if (pausedAtCall >= 100) throw new Error('The first call never finished');
    const project = setUp();
    project.pauseFirstCallAt(pausedAtCall);
    const firstRun = settle(first(project));
    const reached = await Promise.race([
        project.paused,
        firstRun.then(() => 'finished' as const),
    ]);
    if (reached === 'finished') return [];
    const secondRun = settle(second(project));
    await letOtherCallsRun();
    project.resume();
    const [firstResult, secondResult] = await Promise.all([
        firstRun,
        secondRun,
    ]);
    return [
        {
            pausedAtCall,
            state: project.state,
            first: firstResult,
            second: secondResult,
        },
        ...(await runSecondInsideFirst(
            { setUp, first, second },
            pausedAtCall + 1,
        )),
    ];
};

const allSourceNames = (state: ProjectState) => [
    ...(state.dbtConnection.type === DbtProjectType.NONE
        ? []
        : [state.dbtSourceName]),
    ...state.sources.map((source) => source.name),
];

const hasDuplicates = (values: unknown[]) =>
    new Set(values).size !== values.length;

const isAlreadyExists = (result: Settled) =>
    !result.ok && result.error instanceof AlreadyExistsError;

describe('ProjectDbtSourcesService: two source writes at the same time', () => {
    describe.each([false, true])(
        'with individual dbt source compile %s',
        (individualDbtSourceCompile) => {
            it('gives two sources added at the same time different precedences', async () => {
                const interleavings = await runSecondInsideFirst({
                    setUp: () =>
                        createProject({
                            individualDbtSourceCompile,
                            initial: {},
                        }),
                    first: ({ service }) =>
                        service.createProjectDbtSource(account, projectUuid, {
                            name: 'orders',
                            dbtConnection: githubConnection('acme/orders'),
                        }),
                    second: ({ service }) =>
                        service.createProjectDbtSource(account, projectUuid, {
                            name: 'payments',
                            dbtConnection: githubConnection('acme/payments'),
                        }),
                });

                expect(interleavings.length).toBeGreaterThan(0);
                expect(
                    interleavings
                        .filter(({ state }) =>
                            hasDuplicates(
                                state.sources.map(
                                    (source) => source.precedence,
                                ),
                            ),
                        )
                        .map(({ pausedAtCall }) => pausedAtCall),
                ).toEqual([]);
                interleavings.forEach(({ state, first, second }) => {
                    expect(first.ok && second.ok).toBe(true);
                    expect(
                        state.sources.map((source) => source.precedence),
                    ).toEqual([1, 2]);
                });
            });

            it('keeps names different when a source is added while the first source gets its name', async () => {
                const interleavings = await runSecondInsideFirst({
                    setUp: () =>
                        createProject({
                            individualDbtSourceCompile,
                            initial: {},
                        }),
                    first: ({ service }) =>
                        service.createProjectDbtSource(account, projectUuid, {
                            name: 'orders',
                            dbtConnection: githubConnection('acme/orders'),
                        }),
                    second: ({ service }) =>
                        service.updateProjectDbtSource(
                            account,
                            projectUuid,
                            primarySourceUuid,
                            { name: 'orders' },
                        ),
                });

                expect(interleavings.length).toBeGreaterThan(0);
                expect(
                    interleavings
                        .filter(({ state }) =>
                            hasDuplicates(allSourceNames(state)),
                        )
                        .map(({ pausedAtCall }) => pausedAtCall),
                ).toEqual([]);
                interleavings.forEach(({ first, second }) => {
                    expect(
                        [first, second].filter(isAlreadyExists),
                    ).toHaveLength(1);
                });
            });

            it('keeps names different when another source and the first source take the same name at once', async () => {
                const interleavings = await runSecondInsideFirst({
                    setUp: () =>
                        createProject({
                            individualDbtSourceCompile,
                            initial: { sources: [marketingSource()] },
                        }),
                    first: ({ service }) =>
                        service.updateProjectDbtSource(
                            account,
                            projectUuid,
                            marketingSourceUuid,
                            { name: 'orders' },
                        ),
                    second: ({ service }) =>
                        service.updateProjectDbtSource(
                            account,
                            projectUuid,
                            primarySourceUuid,
                            { name: 'orders' },
                        ),
                });

                expect(interleavings.length).toBeGreaterThan(0);
                expect(
                    interleavings
                        .filter(({ state }) =>
                            hasDuplicates(allSourceNames(state)),
                        )
                        .map(({ pausedAtCall }) => pausedAtCall),
                ).toEqual([]);
                interleavings.forEach(({ first, second }) => {
                    expect(
                        [first, second].filter(isAlreadyExists),
                    ).toHaveLength(1);
                });
            });
        },
    );

    describe('with individual dbt source compile on and the first source removed', () => {
        const removedFirstSourceProject = () =>
            createProject({
                individualDbtSourceCompile: true,
                initial: {
                    dbtConnection: { type: DbtProjectType.NONE },
                    sources: [marketingSource()],
                    hasPrimaryExploreNameAllocations: true,
                },
            });

        it.each([
            [
                'adds a source',
                ({ service }: Project) =>
                    service.createProjectDbtSource(account, projectUuid, {
                        name: 'dbt_project',
                        dbtConnection: githubConnection('acme/orders'),
                    }),
            ],
            [
                'renames a source',
                ({ service }: Project) =>
                    service.updateProjectDbtSource(
                        account,
                        projectUuid,
                        marketingSourceUuid,
                        { name: 'dbt_project' },
                    ),
            ],
        ])(
            'refuses the reserved name when a request %s while the project gets its dbt connection back',
            async (_write, write) => {
                const interleavings = await runSecondInsideFirst({
                    setUp: removedFirstSourceProject,
                    first: write,
                    second: (project) => project.giveDbtConnectionBack(),
                });

                expect(interleavings.length).toBeGreaterThan(0);
                interleavings.forEach(({ state, first }) => {
                    expect(isAlreadyExists(first)).toBe(true);
                    expect(state.sources.map((source) => source.name)).toEqual([
                        'marketing',
                    ]);
                });
            },
        );
    });

    it('keeps the name of a first source that is removed while it is renamed', async () => {
        const interleavings = await runSecondInsideFirst({
            setUp: () =>
                createProject({
                    individualDbtSourceCompile: true,
                    initial: {},
                }),
            first: ({ service }) =>
                service.updateProjectDbtSource(
                    account,
                    projectUuid,
                    primarySourceUuid,
                    { name: 'renamed' },
                ),
            second: ({ service }) =>
                service.deleteProjectDbtSource(
                    account,
                    projectUuid,
                    primarySourceUuid,
                ),
        });

        expect(interleavings.length).toBeGreaterThan(0);
        expect(
            interleavings
                .filter(
                    ({ state }) =>
                        state.nameOfRemovedFirstSource !== state.dbtSourceName,
                )
                .map(({ pausedAtCall }) => pausedAtCall),
        ).toEqual([]);
        interleavings.forEach(({ second }) => {
            expect(second.ok).toBe(true);
        });
    });
});
