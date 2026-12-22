import { subject } from '@casl/ability';
import {
    ApiContentActionBody,
    ApiContentBulkActionBody,
    assertUnreachable,
    BulkActionable,
    ChartSourceType,
    ComposerChartContent,
    ContentActionDelete,
    ContentActionMove,
    ContentBulkDeleteResults,
    ContentType,
    DeletedContentFilters,
    DeletedContentItem,
    DeletedContentWithDescendants,
    DirectAccessResourceType,
    FeatureFlags,
    ForbiddenError,
    getErrorMessage,
    KnexPaginateArgs,
    KnexPaginatedData,
    NotFoundError,
    ParameterError,
    SessionUser,
    SpaceContentBase,
    SummaryContent,
} from '@lightdash/common';
import { intersection } from 'es-toolkit/compat';
import { Knex } from 'knex';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { fromSession } from '../../auth/account';
import type { AppGenerateService } from '../../ee/services/AppGenerateService/AppGenerateService';
import { ContentModel } from '../../models/ContentModel/ContentModel';
import {
    ContentArgs,
    ContentFilters,
} from '../../models/ContentModel/ContentModelTypes';
import type { FeatureFlagModel } from '../../models/FeatureFlagModel/FeatureFlagModel';
import { ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { SpaceModel } from '../../models/SpaceModel';
import { ValidationModel } from '../../models/ValidationModel/ValidationModel';
import { wrapSentryTransaction } from '../../utils';
import { BaseService } from '../BaseService';
import type { ComposerChartService } from '../ComposerChartService/ComposerChartService';
import { DashboardService } from '../DashboardService/DashboardService';
import type { DirectAccessService } from '../DirectAccess/DirectAccessService';
import type { DocumentService } from '../DocumentService/DocumentService';
import { SavedChartService } from '../SavedChartsService/SavedChartService';
import { SavedSqlService } from '../SavedSqlService/SavedSqlService';
import type { SpacePermissionService } from '../SpaceService/SpacePermissionService';
import { SpaceService } from '../SpaceService/SpaceService';

// Composer charts have no direct grants, so "Shared with me" never lists them.
type DirectAccessContent = Exclude<
    SummaryContent,
    SpaceContentBase | ComposerChartContent
>;

type ContentServiceArguments = {
    documentService: DocumentService;
    analytics: LightdashAnalytics;
    projectModel: ProjectModel;
    contentModel: ContentModel;
    spaceModel: SpaceModel;
    spaceService: SpaceService;
    dashboardService: DashboardService;
    savedChartService: SavedChartService;
    savedSqlService: SavedSqlService;
    spacePermissionService: SpacePermissionService;
    directAccessService: DirectAccessService;
    validationModel: ValidationModel;
    appMoveService: BulkActionable<Knex> | undefined;
    appGenerateService: AppGenerateService | undefined;
    featureFlagModel: FeatureFlagModel;
    composerChartService: ComposerChartService;
};

export class ContentService extends BaseService {
    private readonly documentService: DocumentService;

    analytics: LightdashAnalytics;

    projectModel: ProjectModel;

    contentModel: ContentModel;

    spaceModel: SpaceModel;

    spaceService: SpaceService;

    dashboardService: DashboardService;

    savedChartService: SavedChartService;

    savedSqlService: SavedSqlService;

    spacePermissionService: SpacePermissionService;

    directAccessService: DirectAccessService;

    validationModel: ValidationModel;

    appMoveService: BulkActionable<Knex> | undefined;

    appGenerateService: AppGenerateService | undefined;

    private readonly featureFlagModel: FeatureFlagModel;

    private readonly composerChartService: ComposerChartService;

    constructor(args: ContentServiceArguments) {
        super();
        this.documentService = args.documentService;
        this.analytics = args.analytics;
        this.projectModel = args.projectModel;
        this.contentModel = args.contentModel;

        this.spaceModel = args.spaceModel;

        this.spaceService = args.spaceService;
        this.dashboardService = args.dashboardService;
        this.savedChartService = args.savedChartService;
        this.savedSqlService = args.savedSqlService;
        this.spacePermissionService = args.spacePermissionService;
        this.directAccessService = args.directAccessService;
        this.validationModel = args.validationModel;
        this.appMoveService = args.appMoveService;
        this.appGenerateService = args.appGenerateService;
        this.featureFlagModel = args.featureFlagModel;
        this.composerChartService = args.composerChartService;
    }

    private async isComposerChartsEnabled(
        user: SessionUser,
        contentTypes: ContentType[] | undefined,
    ): Promise<boolean> {
        if (
            contentTypes &&
            !contentTypes.includes(ContentType.SPACE) &&
            !contentTypes.includes(ContentType.COMPOSER_CHART)
        ) {
            return false;
        }
        const { enabled } = await this.featureFlagModel.get({
            user: {
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            },
            featureFlagId: FeatureFlags.ComposerCharts,
        });
        return enabled;
    }

    private getAppMoveService(): BulkActionable<Knex> {
        if (!this.appMoveService) {
            throw new ParameterError('Data apps are not available');
        }
        return this.appMoveService;
    }

    private getAppGenerateService(): AppGenerateService {
        if (!this.appGenerateService) {
            throw new ParameterError('Data apps are not available');
        }
        return this.appGenerateService;
    }

    async find(
        user: SessionUser,
        filters: ContentFilters,
        queryArgs: ContentArgs,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<SummaryContent[]>> {
        const { organizationUuid } = user;
        if (organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }
        const auditedAbility = this.createAuditedAbility(user);
        const projects = await wrapSentryTransaction(
            'ContentService.find.getAllByOrganizationUuid',
            { organizationUuid },
            async () =>
                this.projectModel.getAllByOrganizationUuid(organizationUuid),
        );
        const projectAccessResults = auditedAbility.canBulk(
            'view',
            projects.map((project) =>
                subject('Project', {
                    organizationUuid,
                    projectUuid: project.projectUuid,
                    metadata: {
                        projectUuid: project.projectUuid,
                        projectName: project.name,
                    },
                }),
            ),
        );
        const projectUuids = projects
            .filter((_, index) => projectAccessResults[index])
            .map((project) => project.projectUuid);
        let allowedProjectUuids = filters.projectUuids
            ? intersection(filters.projectUuids, projectUuids)
            : projectUuids; // todo: move this filter to project model query

        // The vizs-only listing skips space scoping entirely, so gate it on
        // the same permission as the viz library: chart builders only.
        if (filters.dataAppVizsFilter === 'only') {
            const accessResults = auditedAbility.canBulk(
                'manage',
                allowedProjectUuids.map((projectUuid) =>
                    subject('Explore', {
                        organizationUuid,
                        projectUuid,
                        metadata: { projectUuid },
                    }),
                ),
            );
            allowedProjectUuids = allowedProjectUuids.filter(
                (_, index) => accessResults[index],
            );
        }

        if (filters.sharedWithMe === true) {
            return this.findSharedWithMe(
                user,
                {
                    ...filters,
                    projectUuids: allowedProjectUuids,
                    documents: { allowedSpaceUuids: [] },
                },
                queryArgs,
                paginateArgs,
            );
        }

        const spaces = await this.spaceModel.find({
            projectUuids: allowedProjectUuids,
            spaceUuids: filters.spaceUuids,
        });
        const spaceUuids = spaces.map((p) => p.uuid);

        const allowedSpaceUuids =
            await this.spacePermissionService.getAccessibleSpaceUuids(
                'view',
                user,
                spaceUuids,
            );

        const isInsideSpace =
            !!filters.spaceUuids && filters.spaceUuids.length > 0;

        // Personal (space-less) data apps are surfaced only in the top-level
        // "All data apps" browse (opt-in, not space-scoped). The caller always
        // sees their own; project admins also see everyone's in that project.
        const includePersonalDataApps =
            filters.includePersonalDataApps === true &&
            !isInsideSpace &&
            (!filters.contentTypes ||
                filters.contentTypes.includes(ContentType.DATA_APP));
        const personalDataAppAccessResults = includePersonalDataApps
            ? auditedAbility.canBulk(
                  'manage',
                  allowedProjectUuids.map((projectUuid) =>
                      subject('DataApp', {
                          organizationUuid,
                          projectUuid,
                          metadata: { projectUuid },
                      }),
                  ),
              )
            : [];
        const dataApps = includePersonalDataApps
            ? {
                  personalForUserUuid: user.userUuid,
                  personalAdminProjectUuids: allowedProjectUuids.filter(
                      (_, index) => personalDataAppAccessResults[index],
                  ),
              }
            : undefined;

        // When viewing contents of a space, fetch its child spaces
        // and filter by access control so inaccessible children
        // are excluded before pagination.
        let accessibleChildSpaceUuids: string[] | undefined;
        if (isInsideSpace) {
            const childSpaceUuids =
                await this.spaceModel.getChildSpaceUuidsForParents(
                    allowedSpaceUuids,
                );
            accessibleChildSpaceUuids =
                childSpaceUuids.length > 0
                    ? await this.spacePermissionService.getAccessibleSpaceUuids(
                          'view',
                          user,
                          childSpaceUuids,
                      )
                    : [];
        }

        const spaceAccessContexts =
            await this.spacePermissionService.resolveAccessBatch(
                user.userUuid,
                [
                    ...new Set([
                        ...allowedSpaceUuids,
                        ...(accessibleChildSpaceUuids ?? []),
                    ]),
                ].map((spaceUuid) => ({ type: 'space', spaceUuid })),
            );
        const isAllDocuments =
            !isInsideSpace &&
            filters.contentTypes?.length === 1 &&
            filters.contentTypes[0] === ContentType.DOCUMENT;
        const grantedDocumentUuids = isAllDocuments
            ? await this.getViewableGrantedDocumentUuids(
                  user,
                  allowedProjectUuids,
              )
            : undefined;
        // Like personal data apps: the caller sees their own, and project
        // admins see everyone's in that project.
        const includePersonalDocuments =
            isAllDocuments && filters.includePersonalDocuments === true;
        const personalDocumentAdminResults = includePersonalDocuments
            ? auditedAbility.canBulk(
                  'manage',
                  allowedProjectUuids.map((projectUuid) =>
                      subject('Document', {
                          organizationUuid,
                          projectUuid,
                          metadata: { projectUuid },
                      }),
                  ),
              )
            : [];
        const documents = {
            ...(grantedDocumentUuids !== undefined
                ? { grantedUuids: grantedDocumentUuids }
                : {}),
            ...(includePersonalDocuments
                ? {
                      personal: {
                          forUserUuid: user.userUuid,
                          adminProjectUuids: allowedProjectUuids.filter(
                              (_, index) => personalDocumentAdminResults[index],
                          ),
                      },
                  }
                : {}),
            allowedSpaceUuids: spaceAccessContexts.flatMap(
                ({ target, context }) =>
                    context &&
                    auditedAbility.can('view', subject('Document', context))
                        ? [target.spaceUuid]
                        : [],
            ),
        };

        const results = await this.contentModel.findSummaryContents(
            {
                ...filters,
                composerCharts: (await this.isComposerChartsEnabled(
                    user,
                    filters.contentTypes,
                ))
                    ? {
                          allowedSpaceUuids: spaceAccessContexts.flatMap(
                              ({ target, context }) =>
                                  context &&
                                  auditedAbility.can(
                                      'view',
                                      // A copy: CASL tags the object, already cast to Document above.
                                      subject('SavedChart', { ...context }),
                                  )
                                      ? [target.spaceUuid]
                                      : [],
                          ),
                      }
                    : undefined,
                projectUuids: allowedProjectUuids,
                spaceUuids: isAllDocuments ? undefined : allowedSpaceUuids,
                space: {
                    rootSpaces: !isInsideSpace,
                    accessibleChildSpaceUuids,
                },
                dataApps,
                documents,
            },
            queryArgs,
            paginateArgs,
        );

        // Enrich SpaceContentBase items with access data → SpaceContent
        const spaceItems = results.data.filter(
            (item): item is SpaceContentBase =>
                item.contentType === ContentType.SPACE,
        );

        let directAccessMap: Record<string, string[]> = {};
        if (spaceItems.length > 0) {
            directAccessMap =
                await this.spacePermissionService.getDirectAccessUserUuids(
                    spaceItems.map((s) => s.uuid),
                );
        }

        return {
            ...results,
            data: await this.withDirectAccessRoles(
                user,
                results.data.map((item): SummaryContent => {
                    if (item.contentType !== ContentType.SPACE) {
                        return item;
                    }
                    return {
                        ...item,
                        access: directAccessMap[item.uuid] ?? [],
                    };
                }),
            ),
        };
    }

    private async getViewableGrantedDocumentUuids(
        user: SessionUser,
        projectUuids: string[],
    ): Promise<string[]> {
        if (!user.organizationUuid || projectUuids.length === 0) {
            return [];
        }
        const { uuidsByType } =
            await this.directAccessService.findSharedWithMeAccess(
                {
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                },
                projectUuids,
            );
        return this.documentService.filterViewableUuids(
            fromSession(user),
            projectUuids,
            uuidsByType[DirectAccessResourceType.DOCUMENT],
        );
    }

    /**
     * Space-derived access reaches the client through the Space list, but
     * direct grants must be attached to the individual resource.
     */
    private async withDirectAccessRoles(
        user: SessionUser,
        rows: SummaryContent[],
    ): Promise<SummaryContent[]> {
        if (rows.length === 0 || user.organizationUuid === undefined) {
            return rows;
        }
        const uuidsByType = rows.reduce<
            Record<DirectAccessResourceType, string[]>
        >(
            (acc, row) => {
                switch (row.contentType) {
                    case ContentType.DOCUMENT:
                        acc[DirectAccessResourceType.DOCUMENT].push(row.uuid);
                        break;
                    case ContentType.DASHBOARD:
                        acc[DirectAccessResourceType.DASHBOARD].push(row.uuid);
                        break;
                    case ContentType.CHART:
                        acc[
                            row.source === ChartSourceType.SQL
                                ? DirectAccessResourceType.SQL_CHART
                                : DirectAccessResourceType.CHART
                        ].push(row.uuid);
                        break;
                    case ContentType.DATA_APP:
                        acc[DirectAccessResourceType.APP].push(row.uuid);
                        break;
                    default:
                        break;
                }
                return acc;
            },
            {
                [DirectAccessResourceType.DASHBOARD]: [],
                [DirectAccessResourceType.CHART]: [],
                [DirectAccessResourceType.SQL_CHART]: [],
                [DirectAccessResourceType.APP]: [],
                [DirectAccessResourceType.DOCUMENT]: [],
            },
        );

        const rolesByUuid = await this.directAccessService.findGrantedRoles(
            {
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            },
            Object.entries(uuidsByType).map(([resourceType, uuids]) => ({
                resourceType: resourceType as DirectAccessResourceType,
                uuids,
            })),
        );
        if (Object.keys(rolesByUuid).length === 0) {
            return rows;
        }

        return rows.map((row) => {
            const roles = rolesByUuid[row.uuid];
            if (roles === undefined || row.contentType === ContentType.SPACE) {
                return row;
            }
            return { ...row, directAccessRoles: roles };
        });
    }

    private async findSharedWithMe(
        user: SessionUser,
        filters: ContentFilters & { projectUuids: string[] },
        queryArgs: ContentArgs,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<SummaryContent[]>> {
        const emptyPage: KnexPaginatedData<SummaryContent[]> = {
            data: [],
            pagination: {
                ...paginateArgs,
                totalPageCount: 0,
                totalResults: 0,
            },
        };
        // Spaces cannot receive direct grants.
        const grantableTypes = [
            ContentType.DASHBOARD,
            ContentType.CHART,
            ContentType.DATA_APP,
            ...(filters.documents ? [ContentType.DOCUMENT] : []),
        ];
        const contentTypes = filters.contentTypes
            ? filters.contentTypes.filter((contentType) =>
                  grantableTypes.includes(contentType),
              )
            : grantableTypes;
        if (contentTypes.length === 0 || user.organizationUuid === undefined) {
            return emptyPage;
        }

        const { uuidsByType: granted, rolesByType } =
            await this.directAccessService.findSharedWithMeAccess(
                {
                    userUuid: user.userUuid,
                    organizationUuid: user.organizationUuid,
                },
                filters.projectUuids,
            );
        const grantedDocumentUuids = contentTypes.includes(ContentType.DOCUMENT)
            ? await this.documentService.filterViewableUuids(
                  fromSession(user),
                  filters.projectUuids,
                  granted[DirectAccessResourceType.DOCUMENT],
              )
            : [];
        const grantedUuids = [
            ...(contentTypes.includes(ContentType.DOCUMENT)
                ? grantedDocumentUuids
                : []),
            ...(contentTypes.includes(ContentType.DASHBOARD)
                ? granted[DirectAccessResourceType.DASHBOARD]
                : []),
            ...(contentTypes.includes(ContentType.CHART)
                ? [
                      ...granted[DirectAccessResourceType.CHART],
                      ...granted[DirectAccessResourceType.SQL_CHART],
                  ]
                : []),
            ...(contentTypes.includes(ContentType.DATA_APP)
                ? granted[DirectAccessResourceType.APP]
                : []),
        ];
        // Caller-provided uuid/space filters restrict the granted set —
        // they never widen it into ordinary space-accessible content.
        const requestedUuids = filters.uuids ? new Set(filters.uuids) : null;
        const uuids = requestedUuids
            ? grantedUuids.filter((uuid) => requestedUuids.has(uuid))
            : grantedUuids;
        if (uuids.length === 0) {
            return emptyPage;
        }

        const results = await this.contentModel.findSummaryContents(
            {
                projectUuids: filters.projectUuids,
                uuids,
                spaceUuids: filters.spaceUuids,
                contentTypes,
                search: filters.search,
                dataAppVizsFilter: filters.dataAppVizsFilter,
                sharedWithMe: true,
                documents: filters.documents
                    ? {
                          allowedSpaceUuids: [],
                          grantedUuids: grantedDocumentUuids,
                      }
                    : undefined,
            },
            queryArgs,
            paginateArgs,
        );
        return {
            ...results,
            // Spaces are excluded from grantable content types above, so no
            // row needs the SpaceContent access enrichment.
            data: results.data
                .filter(
                    (item): item is DirectAccessContent =>
                        item.contentType !== ContentType.SPACE &&
                        item.contentType !== ContentType.COMPOSER_CHART,
                )
                .map((item) => ({
                    ...item,
                    directAccessRoles:
                        rolesByType[
                            ContentService.getDirectAccessResourceType(item)
                        ][item.uuid] ?? [],
                })),
        };
    }

    private static getDirectAccessResourceType(
        item: DirectAccessContent,
    ): DirectAccessResourceType {
        switch (item.contentType) {
            case ContentType.DOCUMENT:
                return DirectAccessResourceType.DOCUMENT;
            case ContentType.DASHBOARD:
                return DirectAccessResourceType.DASHBOARD;
            case ContentType.DATA_APP:
                return DirectAccessResourceType.APP;
            case ContentType.CHART:
                return item.source === ChartSourceType.SQL
                    ? DirectAccessResourceType.SQL_CHART
                    : DirectAccessResourceType.CHART;
            default:
                return assertUnreachable(
                    item,
                    'Unsupported direct access content type',
                );
        }
    }

    async bulkMove(
        user: SessionUser,
        projectUuid: string,
        content: ApiContentBulkActionBody<ContentActionMove>['content'],
        targetSpaceUuid: string | null,
    ) {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        const database = this.contentModel.getDatabase();

        await database.transaction(async (tx) => {
            const updates = content.map((c) => {
                const moveToSpaceArgs = {
                    projectUuid,
                    itemUuid: c.uuid,
                    targetSpaceUuid,
                };

                const moveToSpaceOptions = {
                    tx,
                    checkForAccess: true,
                    trackEvent: false,
                };

                switch (c.contentType) {
                    case ContentType.DOCUMENT:
                        return this.documentService.moveToSpace(
                            fromSession(user),
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    case ContentType.CHART:
                        switch (c.source) {
                            case ChartSourceType.DBT_EXPLORE:
                                return this.savedChartService.moveToSpace(
                                    user,
                                    moveToSpaceArgs,
                                    moveToSpaceOptions,
                                );
                            case ChartSourceType.SQL:
                                return this.savedSqlService.moveToSpace(
                                    user,
                                    moveToSpaceArgs,
                                    moveToSpaceOptions,
                                );
                            default:
                                return assertUnreachable(
                                    c.source,
                                    `Unknown chart source in bulk move: ${c.source}`,
                                );
                        }

                    case ContentType.DASHBOARD:
                        return this.dashboardService.moveToSpace(
                            user,
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    case ContentType.SPACE:
                        return this.spaceService.moveToSpace(
                            user,
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    case ContentType.DATA_APP:
                        return this.getAppMoveService().moveToSpace(
                            user,
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    case ContentType.COMPOSER_CHART:
                        return this.composerChartService.moveToSpace(
                            fromSession(user),
                            moveToSpaceArgs,
                            { tx },
                        );
                    default:
                        return assertUnreachable(c, 'Unknown content type');
                }
            });

            await Promise.all(updates);
        });

        this.analytics.track({
            event: 'content.bulk_move',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                targetSpaceId: targetSpaceUuid,
                contentCount: content.length,
            },
        });
    }

    async move(
        user: SessionUser,
        projectUuid: string,
        item: ApiContentActionBody<ContentActionMove>['item'],
        targetSpaceUuid: string | null,
    ) {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        const moveToSpaceArgs = {
            projectUuid,
            itemUuid: item.uuid,
            targetSpaceUuid,
        };

        const moveToSpaceOptions = {
            checkForAccess: true,
            trackEvent: true,
        };

        switch (item.contentType) {
            case ContentType.DOCUMENT:
                return this.documentService.moveToSpace(
                    fromSession(user),
                    moveToSpaceArgs,
                    moveToSpaceOptions,
                );
            case ContentType.CHART:
                switch (item.source) {
                    case ChartSourceType.DBT_EXPLORE:
                        return this.savedChartService.moveToSpace(
                            user,
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    case ChartSourceType.SQL:
                        return this.savedSqlService.moveToSpace(
                            user,
                            moveToSpaceArgs,
                            moveToSpaceOptions,
                        );
                    default:
                        return assertUnreachable(
                            item.source,
                            `Unknown chart source in bulk move: ${item.source}`,
                        );
                }

            case ContentType.DASHBOARD:
                return this.dashboardService.moveToSpace(
                    user,
                    moveToSpaceArgs,
                    moveToSpaceOptions,
                );
            case ContentType.SPACE:
                return this.spaceService.moveToSpace(
                    user,
                    moveToSpaceArgs,
                    moveToSpaceOptions,
                );
            case ContentType.DATA_APP:
                return this.getAppMoveService().moveToSpace(
                    user,
                    moveToSpaceArgs,
                    moveToSpaceOptions,
                );
            case ContentType.COMPOSER_CHART:
                return this.composerChartService.moveToSpace(
                    fromSession(user),
                    moveToSpaceArgs,
                );
            default:
                return assertUnreachable(item, 'Unknown content type');
        }
    }

    private async assertProjectViewAccess(
        user: SessionUser,
        projectUuid: string,
    ): Promise<void> {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
    }

    // Per-item permission checks, analytics, soft/permanent-delete branching
    // and cascades all live in each service's delete()
    private async deleteContentItem(
        user: SessionUser,
        projectUuid: string,
        item: ApiContentActionBody<ContentActionDelete>['item'],
    ): Promise<void> {
        switch (item.contentType) {
            case ContentType.DOCUMENT:
                return this.documentService.delete(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            case ContentType.CHART:
                switch (item.source) {
                    case ChartSourceType.DBT_EXPLORE: {
                        const resolvedChartUuid =
                            await this.savedChartService.delete(
                                user,
                                item.uuid,
                                {
                                    projectUuid,
                                },
                            );
                        // Clear the chart's validation errors so the Validator
                        // list updates without waiting for the next run
                        await this.validationModel.deleteChartValidations(
                            resolvedChartUuid,
                            projectUuid,
                        );
                        return;
                    }
                    case ChartSourceType.SQL:
                        await this.savedSqlService.delete(user, item.uuid);
                        return;
                    default:
                        return assertUnreachable(
                            item.source,
                            `Unknown chart source in content delete: ${item.source}`,
                        );
                }
            case ContentType.DASHBOARD: {
                const resolvedDashboardUuid =
                    await this.dashboardService.delete(user, item.uuid, {
                        projectUuid,
                    });
                await this.validationModel.deleteDashboardValidations(
                    resolvedDashboardUuid,
                    projectUuid,
                );
                return;
            }
            case ContentType.SPACE:
                await this.spaceService.delete(user, item.uuid);
                return;
            case ContentType.DATA_APP:
                throw new ParameterError(
                    'Data apps cannot be deleted via content actions',
                );
            case ContentType.COMPOSER_CHART:
                return this.composerChartService.delete(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            default:
                return assertUnreachable(item, 'Unknown content type');
        }
    }

    async delete(
        user: SessionUser,
        projectUuid: string,
        item: ApiContentActionBody<ContentActionDelete>['item'],
    ): Promise<void> {
        await this.assertProjectViewAccess(user, projectUuid);
        await this.deleteContentItem(user, projectUuid, item);
    }

    async bulkDelete(
        user: SessionUser,
        projectUuid: string,
        content: ApiContentBulkActionBody<ContentActionDelete>['content'],
    ): Promise<ContentBulkDeleteResults> {
        await this.assertProjectViewAccess(user, projectUuid);

        const skipped: ContentBulkDeleteResults['skipped'] = [];
        let deletedCount = 0;

        // Sequential on purpose: deletes cascade (spaces delete their charts
        // and dashboards), so parallel deletes over overlapping trees race
        for (const item of content) {
            try {
                // eslint-disable-next-line no-await-in-loop
                await this.deleteContentItem(user, projectUuid, item);
                deletedCount += 1;
            } catch (error: unknown) {
                skipped.push({
                    uuid: item.uuid,
                    contentType: item.contentType,
                    reason:
                        error instanceof ForbiddenError &&
                        error.data.contentAsCodeManaged !== true
                            ? 'You do not have permission to delete this content'
                            : getErrorMessage(error),
                });
            }
        }

        this.analytics.track({
            event: 'content.bulk_delete',
            userId: user.userUuid,
            properties: {
                projectId: projectUuid,
                contentCount: content.length,
                deletedCount,
                skippedCount: skipped.length,
            },
        });

        return { deletedCount, skipped };
    }

    /**
     * Find deleted content in a project using the ContentModel UNION approach.
     */
    async findDeleted(
        user: SessionUser,
        filters: DeletedContentFilters,
        paginateArgs?: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeletedContentWithDescendants[]>> {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const [projectUuid] = filters.projectUuids;
        if (!projectUuid) {
            throw new NotFoundError('Project UUID is required');
        }

        const { name: projectName, organizationUuid } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);

        // Check project access (audited gate)
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        // Non-admins can only see their own deleted content
        // (data-scoping decision, not a permission gate — intentionally unaudited)
        // eslint-disable-next-line lightdash/no-direct-ability-check
        const isAdmin = user.ability.can(
            'manage',
            subject('DeletedContent', { organizationUuid, projectUuid }),
        );
        const deletedByUserUuids = isAdmin
            ? filters.deletedByUserUuids
            : [user.userUuid];

        const contentTypes = filters.contentTypes ?? [
            ContentType.CHART,
            ContentType.DASHBOARD,
            ContentType.SPACE,
            ContentType.DATA_APP,
            ContentType.DOCUMENT,
            ContentType.COMPOSER_CHART,
        ];

        return this.contentModel.findDeletedContents(
            {
                projectUuids: [projectUuid],
                contentTypes,
                search: filters.search,
                deletedByUserUuids,
                dataAppVizsFilter: filters.dataAppVizsFilter,
                documents: { allowedSpaceUuids: [] },
                composerCharts: (await this.isComposerChartsEnabled(
                    user,
                    contentTypes,
                ))
                    ? { allowedSpaceUuids: [] }
                    : undefined,
            },
            paginateArgs,
        );
    }

    /**
     * Restore deleted content
     */
    async restoreContent(
        user: SessionUser,
        projectUuid: string,
        item: DeletedContentItem,
    ): Promise<void> {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        switch (item.contentType) {
            case ContentType.DOCUMENT:
                return this.documentService.restore(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            case ContentType.CHART:
                switch (item.source) {
                    case ChartSourceType.DBT_EXPLORE:
                        return this.savedChartService.restore(user, item.uuid, {
                            projectUuid,
                        });
                    case ChartSourceType.SQL:
                        return this.savedSqlService.restore(user, item.uuid, {
                            projectUuid,
                        });
                    default:
                        return assertUnreachable(
                            item.source,
                            `Unknown chart source: ${item.source}`,
                        );
                }
            case ContentType.DASHBOARD:
                return this.dashboardService.restore(user, item.uuid, {
                    projectUuid,
                });
            case ContentType.SPACE:
                return this.spaceService.restore(user, item.uuid, {
                    projectUuid,
                });
            case ContentType.DATA_APP:
                return this.getAppGenerateService().restoreApp(
                    user,
                    projectUuid,
                    item.uuid,
                );
            case ContentType.COMPOSER_CHART:
                return this.composerChartService.restore(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            default:
                return assertUnreachable(item, 'Unknown content type');
        }
    }

    /**
     * Permanently delete content
     */
    async permanentlyDeleteContent(
        user: SessionUser,
        projectUuid: string,
        item: DeletedContentItem,
    ): Promise<void> {
        if (user.organizationUuid === undefined) {
            throw new NotFoundError('Organization not found');
        }

        const { organizationUuid, name: projectName } =
            await this.projectModel.getSummary(projectUuid);
        const auditedAbility = this.createAuditedAbility(user);
        if (
            auditedAbility.cannot(
                'view',
                subject('Project', {
                    organizationUuid,
                    projectUuid,
                    metadata: { projectUuid, projectName },
                }),
            )
        ) {
            throw new ForbiddenError();
        }

        switch (item.contentType) {
            case ContentType.DOCUMENT:
                return this.documentService.permanentDelete(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            case ContentType.CHART:
                switch (item.source) {
                    case ChartSourceType.DBT_EXPLORE:
                        return this.savedChartService.permanentDelete(
                            user,
                            item.uuid,
                            { projectUuid },
                        );
                    case ChartSourceType.SQL:
                        return this.savedSqlService.permanentDelete(
                            user,
                            item.uuid,
                            { projectUuid },
                        );
                    default:
                        return assertUnreachable(
                            item.source,
                            `Unknown chart source: ${item.source}`,
                        );
                }
            case ContentType.DASHBOARD:
                return this.dashboardService.permanentDelete(user, item.uuid, {
                    projectUuid,
                });
            case ContentType.SPACE:
                return this.spaceService.permanentDelete(user, item.uuid, {
                    projectUuid,
                });
            case ContentType.DATA_APP:
                return this.getAppGenerateService().permanentDeleteApp(
                    user,
                    projectUuid,
                    item.uuid,
                );
            case ContentType.COMPOSER_CHART:
                return this.composerChartService.permanentDelete(
                    fromSession(user),
                    projectUuid,
                    item.uuid,
                );
            default:
                return assertUnreachable(item, 'Unknown content type');
        }
    }
}
