import {
    AlreadyExistsError,
    ChartType,
    isDashboardComposerChartTile,
    PromotionAction,
    UnexpectedServerError,
    type ComposerChartOwner,
    type ComposerStoredChart,
    type DashboardTile,
    type PromotedComposerChart,
    type PromotionChanges,
    type RegisteredAccount,
    type UUID,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type ComposerChartModel } from '../../models/ComposerChartModel';
import { type ComposerChartService } from '../ComposerChartService/ComposerChartService';

export type PromoteComposerChartModel = Pick<
    ComposerChartModel,
    'get' | 'findIdentityBySlug' | 'getOwner' | 'deleteOrphans'
>;

export type PromoteComposerChartService = Pick<
    ComposerChartService,
    | 'isEnabled'
    | 'preflightDashboard'
    | 'preflightSpaceWrite'
    | 'preflightPipeline'
    | 'writeFromCode'
>;

type ComposerChartChange = NonNullable<
    PromotionChanges['composerCharts']
>[number];

const getComposerChartUuids = (tiles: DashboardTile[]) => [
    ...new Set(
        tiles
            .filter(isDashboardComposerChartTile)
            .flatMap((tile) => tile.properties.composerChartUuid ?? []),
    ),
];

// Promote rebinds a custom chart type to its upstream copy, so the binding never matches the source's
const withoutChartTypeBinding = (chart: ComposerStoredChart) => {
    if (
        chart.chartConfig.type !== ChartType.DATA_APP_VIZ ||
        chart.chartConfig.config === undefined
    ) {
        return chart;
    }
    const { dataAppVizUuid, dataAppVizVersion, ...config } =
        chart.chartConfig.config;
    return { ...chart, chartConfig: { ...chart.chartConfig, config } };
};

/** Matched by slug: a dashboard-owned chart to one on the upstream dashboard, a space-owned chart to a space-owned one. */
export const getComposerChartChanges = async (
    composerChartModel: PromoteComposerChartModel,
    tiles: DashboardTile[],
    upstream: { projectUuid: UUID; dashboardUuid: UUID | null },
    getSpacePath: (spaceUuid: UUID) => Promise<string>,
): Promise<ComposerChartChange[]> => {
    const changes: ComposerChartChange[] = [];
    for (const chartUuid of getComposerChartUuids(tiles)) {
        /* eslint-disable no-await-in-loop */
        const source = await composerChartModel.get(chartUuid);
        const promoted: PromotedComposerChart = {
            uuid: source.uuid,
            oldUuid: source.uuid,
            slug: source.slug,
            projectUuid: upstream.projectUuid,
            name: source.name,
            description: source.description,
            chart: source.chart,
            spacePath:
                source.owner.type === 'space'
                    ? await getSpacePath(source.owner.spaceUuid)
                    : null,
        };
        const identity = await composerChartModel.findIdentityBySlug(
            upstream.projectUuid,
            source.slug,
        );
        // Live or trashed, the slug's chart must have the same kind of owner
        if (
            identity &&
            identity.owner.type !==
                (promoted.spacePath === null ? 'dashboard' : 'space')
        ) {
            throw new AlreadyExistsError(
                `Composer chart "${source.slug}" already belongs to a ${identity.owner.type} in the upstream project`,
            );
        }
        if (!identity || identity.deleted) {
            changes.push({ action: PromotionAction.CREATE, data: promoted });
        } else {
            if (
                identity.owner.type === 'dashboard' &&
                identity.owner.dashboardUuid !== upstream.dashboardUuid
            ) {
                throw new AlreadyExistsError(
                    `Composer chart "${source.slug}" already belongs to another dashboard in the upstream project`,
                );
            }
            const current = await composerChartModel.get(identity.uuid);
            const unchanged =
                current.name === source.name &&
                current.description === source.description &&
                isEqual(current.pipeline, source.pipeline) &&
                isEqual(
                    withoutChartTypeBinding(current.chart),
                    withoutChartTypeBinding(source.chart),
                );
            changes.push({
                action: unchanged
                    ? PromotionAction.NO_CHANGES
                    : PromotionAction.UPDATE,
                data: { ...promoted, uuid: identity.uuid },
            });
        }
        /* eslint-enable no-await-in-loop */
    }
    return changes;
};

/** Runs the pipeline checks a save would, against the upstream project, before anything is written. */
export const preflightComposerChartChanges = async (
    composerChartModel: PromoteComposerChartModel,
    composerChartService: PromoteComposerChartService,
    account: RegisteredAccount,
    upstream: { organizationUuid: string; projectUuid: string },
    changes: ComposerChartChange[],
) => {
    for (const change of changes) {
        if (change.action !== PromotionAction.NO_CHANGES) {
            /* eslint-disable no-await-in-loop */
            const { pipeline } = await composerChartModel.get(
                change.data.oldUuid,
            );
            await composerChartService.preflightPipeline(
                account,
                upstream,
                pipeline,
            );
            /* eslint-enable no-await-in-loop */
        }
    }
};

/** Writes through the content-as-code save, so every save check runs again upstream. */
export const upsertComposerCharts = async (
    composerChartModel: PromoteComposerChartModel,
    composerChartService: PromoteComposerChartService,
    account: RegisteredAccount,
    promotionChanges: PromotionChanges,
): Promise<PromotionChanges> => {
    const changes = promotionChanges.composerCharts ?? [];
    if (changes.length === 0) return promotionChanges;
    const [dashboardChange] = promotionChanges.dashboards;
    // On this dashboard, or in the space matching the source path (an updated match moves there, as classic charts do)
    const getOwner = ({ data }: ComposerChartChange): ComposerChartOwner => {
        if (data.spacePath === null) {
            return {
                type: 'dashboard',
                dashboardUuid: dashboardChange.data.uuid,
            };
        }
        const space = promotionChanges.spaces.find(
            (change) => change.data.path === data.spacePath,
        );
        if (!space) {
            throw new UnexpectedServerError(
                `Missing space with path "${data.spacePath}" to promote`,
            );
        }
        return { type: 'space', spaceUuid: space.data.uuid };
    };
    const upstreamUuids = new Map<string, string>();
    // One at a time: composer slugs take no lock
    for (const change of changes) {
        const { action, data } = change;
        if (action === PromotionAction.NO_CHANGES) {
            upstreamUuids.set(data.oldUuid, data.uuid);
        } else {
            /* eslint-disable no-await-in-loop */
            const { pipeline } = await composerChartModel.get(data.oldUuid);
            const uuid = await composerChartService.writeFromCode(
                account,
                data.projectUuid,
                {
                    slug: data.slug,
                    owner: getOwner(change),
                    moveLiveSpaceChart: true,
                    liveUuid:
                        action === PromotionAction.UPDATE ? data.uuid : null,
                    name: data.name,
                    description: data.description,
                    pipeline,
                    chart: data.chart,
                },
            );
            /* eslint-enable no-await-in-loop */
            upstreamUuids.set(data.oldUuid, uuid);
        }
    }
    return {
        ...promotionChanges,
        dashboards: [
            {
                ...dashboardChange,
                data: {
                    ...dashboardChange.data,
                    tiles: dashboardChange.data.tiles.map((tile) =>
                        isDashboardComposerChartTile(tile) &&
                        tile.properties.composerChartUuid
                            ? {
                                  ...tile,
                                  properties: {
                                      ...tile.properties,
                                      composerChartUuid:
                                          upstreamUuids.get(
                                              tile.properties.composerChartUuid,
                                          ) ?? null,
                                  },
                              }
                            : tile,
                    ),
                },
            },
        ],
    };
};
