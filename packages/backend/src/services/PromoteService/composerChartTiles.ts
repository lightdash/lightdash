import {
    AlreadyExistsError,
    ConflictError,
    isDashboardComposerChartTile,
    PromotionAction,
    UnexpectedServerError,
    type ComposerChart,
    type ComposerChartOwner,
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
    'get' | 'findIdentityBySlug' | 'getOwner' | 'moveToSpace' | 'deleteOrphans'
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

/** The chart must still have the owner the promote checks ran on. */
const assertCheckedOwner = (
    source: Pick<ComposerChart, 'uuid' | 'owner'>,
    sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
) => {
    if (!isEqual(source.owner, sourceOwners.get(source.uuid))) {
        throw new ConflictError(
            'A composer chart on this dashboard moved during the promotion. Try again.',
        );
    }
};

/** Matched by slug: a dashboard-owned chart to one on the upstream dashboard, a space-owned chart to a space-owned one. */
export const getComposerChartChanges = async (
    composerChartModel: PromoteComposerChartModel,
    tiles: DashboardTile[],
    upstream: { projectUuid: UUID; dashboardUuid: UUID | null },
    /** Each tile chart's owner, as the caller checked it */
    sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
    getSpacePath: (spaceUuid: UUID) => Promise<string>,
): Promise<ComposerChartChange[]> => {
    const changes: ComposerChartChange[] = [];
    for (const chartUuid of getComposerChartUuids(tiles)) {
        /* eslint-disable no-await-in-loop */
        const source = await composerChartModel.get(chartUuid);
        assertCheckedOwner(source, sourceOwners);
        const { owner } = source;
        const promoted: PromotedComposerChart = {
            uuid: source.uuid,
            oldUuid: source.uuid,
            slug: source.slug,
            projectUuid: upstream.projectUuid,
            name: source.name,
            description: source.description,
            chart: source.chart,
            spacePath:
                owner.type === 'space'
                    ? await getSpacePath(owner.spaceUuid)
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
            const sameText =
                current.name === source.name &&
                current.description === source.description;
            // A space's chart changes as a classic chart does: a newer source, or another name or description
            const unchanged =
                promoted.spacePath === null
                    ? sameText &&
                      isEqual(current.pipeline, source.pipeline) &&
                      isEqual(current.chart, source.chart)
                    : sameText && source.updatedAt <= current.updatedAt;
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
    sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
) => {
    for (const change of changes) {
        if (change.action !== PromotionAction.NO_CHANGES) {
            /* eslint-disable no-await-in-loop */
            const source = await composerChartModel.get(change.data.oldUuid);
            assertCheckedOwner(source, sourceOwners);
            const { pipeline } = source;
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
    sourceOwners: ReadonlyMap<string, ComposerChartOwner>,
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
            const source = await composerChartModel.get(data.oldUuid);
            assertCheckedOwner(source, sourceOwners);
            const { pipeline } = source;
            const target = getOwner(change);
            if (target.type === 'space' && action === PromotionAction.UPDATE) {
                // As classic: the match moves to the path's space, unchecked where it was; the write is checked there
                const { owner: current } = await composerChartModel.getOwner(
                    data.uuid,
                );
                if (current.type !== 'space') {
                    throw new AlreadyExistsError(
                        `Composer chart "${data.slug}" already belongs to a dashboard in the upstream project`,
                    );
                }
                if (current.spaceUuid !== target.spaceUuid) {
                    await composerChartModel.moveToSpace({
                        projectUuid: data.projectUuid,
                        composerChartUuid: data.uuid,
                        sourceSpaceUuid: current.spaceUuid,
                        targetSpaceUuid: target.spaceUuid,
                    });
                }
            }
            const uuid = await composerChartService.writeFromCode(
                account,
                data.projectUuid,
                {
                    slug: data.slug,
                    owner: target,
                    liveOwner:
                        target.type === 'space'
                            ? target
                            : { type: 'dashboard' },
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
