import {
    ContentType,
    DBFieldTypes,
    type ContentVerificationInfo,
    type VerifiedContentListItem,
} from '@lightdash/common';
import { Knex } from 'knex';
import { AppsTableName, AppVersionsTableName } from '../database/entities/apps';
import {
    ContentVerificationTableName,
    type CreateDbContentVerification,
} from '../database/entities/contentVerification';
import {
    DashboardsTableName,
    DashboardVersionsTableName,
} from '../database/entities/dashboards';
import { DocumentsTableName } from '../database/entities/documents';
import {
    SavedChartsTableName,
    SavedChartVersionFieldsTableName,
    SavedChartVersionsTableName,
} from '../database/entities/savedCharts';
import { SpaceTableName } from '../database/entities/spaces';
import { UserTableName } from '../database/entities/users';
import { BoltSearchService } from '../services/BoltSearchService/BoltSearchService';

type ContentVerificationModelArguments = {
    database: Knex;
    boltSearchService?: BoltSearchService;
};

export class ContentVerificationModel {
    private readonly database: Knex;

    private readonly boltSearchService: BoltSearchService;

    constructor(args: ContentVerificationModelArguments) {
        this.database = args.database;
        this.boltSearchService =
            args.boltSearchService ?? new BoltSearchService();
    }

    async getByContent(
        contentType: ContentType,
        contentUuid: string,
        trx?: Knex,
    ): Promise<ContentVerificationInfo | null> {
        const row = await (trx ?? this.database)(ContentVerificationTableName)
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.content_type`, contentType)
            .where(`${ContentVerificationTableName}.content_uuid`, contentUuid)
            .select(
                `${ContentVerificationTableName}.verified_at`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
            )
            .first();

        if (!row) return null;

        return {
            verifiedBy: {
                userUuid: row.user_uuid,
                firstName: row.first_name,
                lastName: row.last_name,
            },
            verifiedAt: row.verified_at,
        };
    }

    async getByContentUuids(
        contentType: ContentType,
        contentUuids: string[],
    ): Promise<Map<string, ContentVerificationInfo>> {
        if (contentUuids.length === 0) return new Map();

        const rows = await this.database(ContentVerificationTableName)
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.content_type`, contentType)
            .whereIn(
                `${ContentVerificationTableName}.content_uuid`,
                contentUuids,
            )
            .select(
                `${ContentVerificationTableName}.content_uuid`,
                `${ContentVerificationTableName}.verified_at`,
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
            );

        const result = new Map<string, ContentVerificationInfo>();
        for (const row of rows) {
            result.set(row.content_uuid, {
                verifiedBy: {
                    userUuid: row.user_uuid,
                    firstName: row.first_name ?? '',
                    lastName: row.last_name ?? '',
                },
                verifiedAt: row.verified_at,
            });
        }
        return result;
    }

    async verify(
        contentType: ContentType,
        contentUuid: string,
        projectUuid: string,
        userUuid: string,
    ): Promise<void> {
        const data: CreateDbContentVerification = {
            content_type: contentType,
            content_uuid: contentUuid,
            project_uuid: projectUuid,
            verified_by_user_uuid: userUuid,
        };

        await this.database.transaction(async (trx) => {
            if (contentType === ContentType.DATA_APP) {
                await trx(AppsTableName)
                    .where('app_id', contentUuid)
                    .forUpdate()
                    .first('app_id');
            }
            await trx(ContentVerificationTableName)
                .insert(data)
                .onConflict(['content_type', 'content_uuid'])
                .merge({
                    verified_by_user_uuid: userUuid,
                    verified_at: trx.fn.now(),
                });

            await this.boltSearchService.index({
                projectUuid,
                items: [
                    {
                        kind: contentType as `${ContentType}`,
                        uuid: contentUuid,
                    },
                ],
                source: 'ContentVerificationModel.verify',
                trx,
            });
        });
    }

    async unverify(
        contentType: ContentType,
        contentUuid: string,
        trx?: Knex,
    ): Promise<boolean> {
        const db = trx ?? this.database;
        const deleted = await db(ContentVerificationTableName)
            .where({
                content_type: contentType,
                content_uuid: contentUuid,
            })
            .delete();

        if (deleted === 0) return false;

        await this.boltSearchService.index({
            items: [
                { kind: contentType as `${ContentType}`, uuid: contentUuid },
            ],
            source: 'ContentVerificationModel.unverify',
            trx,
        });

        return true;
    }

    async getAllForProject(
        projectUuid: string,
    ): Promise<VerifiedContentListItem[]> {
        const chartRows = await this.database(ContentVerificationTableName)
            .innerJoin(
                SavedChartsTableName,
                `${ContentVerificationTableName}.content_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .innerJoin(
                SpaceTableName,
                `${SavedChartsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(
                `${ContentVerificationTableName}.content_type`,
                ContentType.CHART,
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select(
                `${ContentVerificationTableName}.content_verification_uuid`,
                `${ContentVerificationTableName}.content_type`,
                `${ContentVerificationTableName}.content_uuid`,
                `${SavedChartsTableName}.name`,
                `${SavedChartsTableName}.slug`,
                `${SavedChartsTableName}.description`,
                `${SavedChartsTableName}.views_count`,
                `${SavedChartsTableName}.last_version_chart_kind`,
                this.database
                    .ref(`${SavedChartsTableName}.last_version_updated_at`)
                    .as('last_updated_at'),
                this.database(SavedChartVersionsTableName)
                    .select('explore_name')
                    .whereRaw(
                        `${SavedChartVersionsTableName}.saved_query_id = ${SavedChartsTableName}.saved_query_id`,
                    )
                    .orderBy('created_at', 'desc')
                    .limit(1)
                    .as('explore_name'),
                `${SpaceTableName}.space_uuid`,
                this.database.ref(`${SpaceTableName}.name`).as('space_name'),
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${ContentVerificationTableName}.verified_at`,
            );

        const dashboardRows = await this.database(ContentVerificationTableName)
            .innerJoin(
                DashboardsTableName,
                `${ContentVerificationTableName}.content_uuid`,
                `${DashboardsTableName}.dashboard_uuid`,
            )
            .innerJoin(
                SpaceTableName,
                `${DashboardsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(
                `${ContentVerificationTableName}.content_type`,
                ContentType.DASHBOARD,
            )
            .whereNull(`${DashboardsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select(
                `${ContentVerificationTableName}.content_verification_uuid`,
                `${ContentVerificationTableName}.content_type`,
                `${ContentVerificationTableName}.content_uuid`,
                `${DashboardsTableName}.name`,
                `${DashboardsTableName}.slug`,
                `${DashboardsTableName}.description`,
                `${DashboardsTableName}.views_count`,
                this.database(DashboardVersionsTableName)
                    .select('created_at')
                    .whereRaw(
                        `${DashboardVersionsTableName}.dashboard_id = ${DashboardsTableName}.dashboard_id`,
                    )
                    .orderBy('created_at', 'desc')
                    .limit(1)
                    .as('last_updated_at'),
                `${SpaceTableName}.space_uuid`,
                this.database.ref(`${SpaceTableName}.name`).as('space_name'),
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${ContentVerificationTableName}.verified_at`,
            );

        const toBaseItem = (row: {
            content_verification_uuid: string;
            content_uuid: string;
            name: string;
            description: string | null;
            views_count: number;
            last_updated_at: Date | null;
            space_uuid: string;
            space_name: string;
            user_uuid: string;
            first_name: string;
            last_name: string;
            verified_at: Date;
        }) => ({
            uuid: row.content_verification_uuid,
            contentUuid: row.content_uuid,
            name: row.name,
            description: row.description ?? null,
            spaceUuid: row.space_uuid,
            spaceName: row.space_name,
            views: row.views_count,
            lastUpdatedAt: row.last_updated_at,
            verifiedBy: {
                userUuid: row.user_uuid,
                firstName: row.first_name,
                lastName: row.last_name,
            },
            verifiedAt: row.verified_at,
        });

        const charts: VerifiedContentListItem[] = chartRows.map((row) => ({
            ...toBaseItem(row),
            contentType: ContentType.CHART,
            slug: row.slug,
            chartKind: row.last_version_chart_kind,
            exploreName: row.explore_name ?? null,
        }));

        const dashboards: VerifiedContentListItem[] = dashboardRows.map(
            (row) => ({
                ...toBaseItem(row),
                contentType: ContentType.DASHBOARD,
                slug: row.slug,
            }),
        );

        const dataAppRows = await this.database(ContentVerificationTableName)
            .innerJoin(
                AppsTableName,
                `${ContentVerificationTableName}.content_uuid`,
                `${AppsTableName}.app_id`,
            )
            .innerJoin(
                SpaceTableName,
                `${AppsTableName}.space_uuid`,
                `${SpaceTableName}.space_uuid`,
            )
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(
                `${ContentVerificationTableName}.content_type`,
                ContentType.DATA_APP,
            )
            .whereNull(`${AppsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select(
                `${ContentVerificationTableName}.content_verification_uuid`,
                `${ContentVerificationTableName}.content_type`,
                `${ContentVerificationTableName}.content_uuid`,
                `${AppsTableName}.name`,
                `${AppsTableName}.slug`,
                `${AppsTableName}.description`,
                `${AppsTableName}.views_count`,
                this.database(AppVersionsTableName)
                    .select('created_at')
                    .whereRaw(
                        `${AppVersionsTableName}.app_id = ${AppsTableName}.app_id`,
                    )
                    .orderBy('created_at', 'desc')
                    .limit(1)
                    .as('last_updated_at'),
                `${SpaceTableName}.space_uuid`,
                this.database.ref(`${SpaceTableName}.name`).as('space_name'),
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${ContentVerificationTableName}.verified_at`,
            );

        const dataApps: VerifiedContentListItem[] = dataAppRows.map((row) => ({
            ...toBaseItem(row),
            contentType: ContentType.DATA_APP,
            slug: row.slug,
        }));

        const documentRows = await this.database(ContentVerificationTableName)
            .innerJoin(
                DocumentsTableName,
                `${ContentVerificationTableName}.content_uuid`,
                `${DocumentsTableName}.document_uuid`,
            )
            .innerJoin(
                SpaceTableName,
                `${DocumentsTableName}.space_id`,
                `${SpaceTableName}.space_id`,
            )
            .leftJoin(
                UserTableName,
                `${ContentVerificationTableName}.verified_by_user_uuid`,
                `${UserTableName}.user_uuid`,
            )
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(
                `${ContentVerificationTableName}.content_type`,
                ContentType.DOCUMENT,
            )
            .whereNull(`${DocumentsTableName}.deleted_at`)
            .whereNull(`${SpaceTableName}.deleted_at`)
            .select(
                `${ContentVerificationTableName}.content_verification_uuid`,
                `${ContentVerificationTableName}.content_type`,
                `${ContentVerificationTableName}.content_uuid`,
                `${DocumentsTableName}.name`,
                `${DocumentsTableName}.slug`,
                `${DocumentsTableName}.description`,
                this.database
                    .ref(`${DocumentsTableName}.document_views_count`)
                    .as('views_count'),
                this.database
                    .ref(`${DocumentsTableName}.updated_at`)
                    .as('last_updated_at'),
                `${SpaceTableName}.space_uuid`,
                this.database.ref(`${SpaceTableName}.name`).as('space_name'),
                `${UserTableName}.user_uuid`,
                `${UserTableName}.first_name`,
                `${UserTableName}.last_name`,
                `${ContentVerificationTableName}.verified_at`,
            );
        const documents: VerifiedContentListItem[] = documentRows.map(
            (row) => ({
                ...toBaseItem(row),
                contentType: ContentType.DOCUMENT,
                slug: row.slug,
            }),
        );
        return [...charts, ...dashboards, ...dataApps, ...documents];
    }

    async getVerifiedFieldUsage(
        projectUuid: string,
    ): Promise<Map<string, number>> {
        const rows = await this.database(ContentVerificationTableName)
            .innerJoin(
                SavedChartsTableName,
                `${ContentVerificationTableName}.content_uuid`,
                `${SavedChartsTableName}.saved_query_uuid`,
            )
            .innerJoin(
                SavedChartVersionsTableName,
                `${SavedChartsTableName}.saved_query_id`,
                `${SavedChartVersionsTableName}.saved_query_id`,
            )
            .innerJoin(
                SavedChartVersionFieldsTableName,
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                `${SavedChartVersionFieldsTableName}.saved_queries_version_id`,
            )
            .where(`${ContentVerificationTableName}.project_uuid`, projectUuid)
            .where(
                `${ContentVerificationTableName}.content_type`,
                ContentType.CHART,
            )
            .whereNull(`${SavedChartsTableName}.deleted_at`)
            .where(
                `${SavedChartVersionsTableName}.saved_queries_version_id`,
                this.database.raw(
                    `(SELECT MAX(saved_queries_version_id) FROM ${SavedChartVersionsTableName} WHERE saved_query_id = ${SavedChartsTableName}.saved_query_id)`,
                ),
            )
            .groupBy(
                `${SavedChartVersionFieldsTableName}.name`,
                `${SavedChartVersionFieldsTableName}.field_type`,
            )
            .select({
                field_id: `${SavedChartVersionFieldsTableName}.name`,
                field_type: `${SavedChartVersionFieldsTableName}.field_type`,
                usage: this.database.raw(
                    `count(distinct ${SavedChartsTableName}.saved_query_id)`,
                ),
            });

        const result = new Map<string, number>();
        for (const row of rows as Array<{
            field_id: string;
            field_type: DBFieldTypes;
            usage: string;
        }>) {
            result.set(`${row.field_id}::${row.field_type}`, Number(row.usage));
        }
        return result;
    }
}
