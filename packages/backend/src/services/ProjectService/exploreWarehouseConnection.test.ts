import {
    ExploreType,
    getDefaultStartOfWeek,
    NotFoundError,
    SupportedDbtAdapter,
    WarehouseTypes,
    WeekDay,
    type Explore,
} from '@lightdash/common';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { credentialRedactionCases } from '../WarehouseConnectionService/credentialRedactionFixtures.mock';
import { ProjectService } from './ProjectService';

const explore: Explore = {
    name: 'orders',
    label: 'Orders',
    baseTable: 'orders',
    tags: [],
    tables: {},
    joinedTables: [],
    targetDatabase: SupportedDbtAdapter.TRINO,
};
const account = fromSession(defaultSessionUser, 'session-cookie');

describe('explore response connection metadata', () => {
    it.each(
        credentialRedactionCases.flatMap(({ name, credentials }) =>
            [false, true].map((extra) => ({ name, credentials, extra })),
        ),
    )(
        'returns only dialect metadata for $name with extra connection $extra',
        async ({ extra, credentials }) => {
            const target = extra
                ? ({ kind: 'extra', warehouseConnectionUuid: 'extra' } as const)
                : ({ kind: 'original' } as const);
            const service = new ProjectService({
                lightdashConfig: lightdashConfigMock,
                projectModel: {
                    getExploreWarehouseConnectionUuid: vi
                        .fn()
                        .mockResolvedValue(
                            extra ? 'extra' : 'original-identity',
                        ),
                    resolveWarehouseCredentialRead: vi
                        .fn()
                        .mockResolvedValue(target),
                    getWarehouseCredentialsForBinding: vi
                        .fn()
                        .mockResolvedValue({
                            ...credentials,
                            startOfWeek: WeekDay.SUNDAY,
                        }),
                },
                warehouseConnectionModel: {
                    getProject: vi
                        .fn()
                        .mockResolvedValue({ projectUuid: 'project' }),
                    getCredentials: vi.fn().mockResolvedValue({
                        ...credentials,
                        startOfWeek: WeekDay.WEDNESDAY,
                    }),
                },
            } as unknown as ConstructorParameters<typeof ProjectService>[0]);
            vi.spyOn(service, 'getExplore').mockResolvedValue(explore);
            const response = await service.getExploreResponse(
                account,
                'project',
                'orders',
            );
            expect(response.warehouseConnection).toEqual({
                warehouseConnectionUuid: extra ? 'extra' : null,
                warehouseType: credentials.type,
                startOfWeek: extra ? WeekDay.WEDNESDAY : WeekDay.SUNDAY,
            });
            expect(JSON.stringify(response)).not.toContain('__SECRET_');
            vi.spyOn(service, 'getExplore').mockResolvedValue({
                ...explore,
                type: ExploreType.EXTERNAL_SOURCE,
            });
            expect(
                (await service.getExploreResponse(account, 'project', 'orders'))
                    .warehouseConnection.warehouseType,
            ).toBe(WarehouseTypes.DUCKDB);
        },
    );
});

describe('getStartOfWeekByExplore', () => {
    const events: Explore = { ...explore, name: 'events' };
    const readsPeriod = (target: Explore): Explore => ({
        ...target,
        joinedTables: [
            {
                parameterReferences: ['period.end'],
            } as unknown as Explore['joinedTables'][number],
        ],
    });
    const buildService = ({
        projectRanges,
        extraCredentials,
        connectionMap = Promise.resolve({ orders: null, events: 'extra' }),
        originalCredentials = Promise.resolve({
            type: WarehouseTypes.TRINO,
            startOfWeek: WeekDay.WEDNESDAY,
        }),
    }: {
        projectRanges: boolean;
        extraCredentials: Promise<unknown>;
        originalCredentials?: Promise<unknown>;
        connectionMap?: Promise<Record<string, string | null>>;
    }) => {
        const getWarehouseCredentialsForBinding = vi.fn(
            () => originalCredentials,
        );
        const getCredentials = vi.fn(() => extraCredentials);
        const service = new ProjectService({
            lightdashConfig: lightdashConfigMock,
            projectParametersModel: {
                find: vi.fn().mockResolvedValue(
                    projectRanges
                        ? [
                              {
                                  name: 'period',
                                  config: {
                                      label: 'Period',
                                      type: 'date_range',
                                  },
                              },
                          ]
                        : [],
                ),
            },
            projectModel: {
                findAllExploreWarehouseConnectionUuids: vi.fn(
                    () => connectionMap,
                ),
                resolveWarehouseCredentialRead: vi.fn(
                    async (
                        _projectUuid: string,
                        binding: { warehouseConnectionUuid: string | null },
                    ) =>
                        binding.warehouseConnectionUuid === null
                            ? { kind: 'original' }
                            : {
                                  kind: 'extra',
                                  warehouseConnectionUuid:
                                      binding.warehouseConnectionUuid,
                              },
                ),
                getWarehouseCredentialsForBinding,
            },
            warehouseConnectionModel: {
                getProject: vi.fn().mockResolvedValue({ projectUuid: 'p' }),
                getCredentials,
            },
        } as unknown as ConstructorParameters<typeof ProjectService>[0]);
        return { service, getWarehouseCredentialsForBinding, getCredentials };
    };

    it("reads each explore's connection and never throws without a warehouse", async () => {
        const { service } = buildService({
            projectRanges: true,
            // A live-source-only project has no warehouse credentials row
            originalCredentials: Promise.reject(
                new NotFoundError(
                    'Cannot find any warehouse credentials for project.',
                ),
            ),
            extraCredentials: Promise.resolve({
                type: WarehouseTypes.TRINO,
                startOfWeek: WeekDay.WEDNESDAY,
            }),
        });
        await expect(
            service.getStartOfWeekByExplore('p', [
                readsPeriod(explore),
                readsPeriod(events),
            ]),
        ).resolves.toEqual({ orders: null, events: WeekDay.WEDNESDAY });
    });

    it('falls back to the adapter default when one connection cannot be read', async () => {
        const { service } = buildService({
            projectRanges: true,
            extraCredentials: Promise.reject(
                new Error('Unable to decrypt the connection credentials'),
            ),
        });
        await expect(
            service.getStartOfWeekByExplore('p', [
                readsPeriod(explore),
                readsPeriod(events),
            ]),
        ).resolves.toEqual({
            orders: WeekDay.WEDNESDAY,
            events: getDefaultStartOfWeek(SupportedDbtAdapter.TRINO),
        });
    });

    it('reads no connection when no date range can resolve', async () => {
        const { service, getWarehouseCredentialsForBinding, getCredentials } =
            buildService({
                projectRanges: false,
                extraCredentials: Promise.reject(new Error('retired')),
            });
        await expect(
            service.getStartOfWeekByExplore('p', [explore, events]),
        ).resolves.toEqual({});
        expect(getWarehouseCredentialsForBinding).not.toHaveBeenCalled();
        expect(getCredentials).not.toHaveBeenCalled();
    });

    it('reads only the connection of an explore that defines a range', async () => {
        const { service, getWarehouseCredentialsForBinding } = buildService({
            projectRanges: false,
            extraCredentials: Promise.resolve({
                type: WarehouseTypes.TRINO,
                startOfWeek: WeekDay.FRIDAY,
            }),
        });
        const rangeEvents: Explore = {
            ...events,
            tables: {
                events: {
                    name: 'events',
                    parameters: {
                        period: { label: 'Period', type: 'date_range' },
                    },
                    parameterReferences: ['events.period.start'],
                    dimensions: {},
                    metrics: {},
                } as unknown as Explore['tables'][string],
            },
            baseTable: 'events',
        };
        await expect(
            service.getStartOfWeekByExplore('p', [explore, rangeEvents]),
        ).resolves.toEqual({ events: WeekDay.FRIDAY });
        expect(getWarehouseCredentialsForBinding).not.toHaveBeenCalled();
    });

    it.each([
        {
            readsRangeIn: 'its sql_from',
            target: {
                ...events,
                baseTable: 'events',
                tables: {
                    events: {
                        name: 'events',
                        sqlTable:
                            '(SELECT * FROM events WHERE day <= ${ld.parameters.period.end})',
                        parameterReferences: [],
                        dimensions: {},
                        metrics: {},
                    } as unknown as Explore['tables'][string],
                },
            },
        },
        // A table calculation lives in the query, not the explore
        { readsRangeIn: 'a table calculation', target: events },
    ])(
        'reads the connection of an explore whose range is read in $readsRangeIn',
        async ({ target }) => {
            const { service } = buildService({
                projectRanges: true,
                extraCredentials: Promise.resolve({
                    type: WarehouseTypes.TRINO,
                    startOfWeek: WeekDay.FRIDAY,
                }),
            });
            await expect(
                service.getStartOfWeekByExplore('p', [target]),
            ).resolves.toEqual({ events: WeekDay.FRIDAY });
        },
    );

    it('falls back to adapter defaults when the connection map cannot be read', async () => {
        const { service } = buildService({
            projectRanges: true,
            extraCredentials: Promise.resolve({
                type: WarehouseTypes.TRINO,
                startOfWeek: WeekDay.FRIDAY,
            }),
            connectionMap: Promise.reject(new Error('connection map failed')),
        });
        await expect(
            service.getStartOfWeekByExplore('p', [readsPeriod(events)]),
        ).resolves.toEqual({
            events: getDefaultStartOfWeek(SupportedDbtAdapter.TRINO),
        });
    });
});
