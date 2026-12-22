import {
    AnyType,
    CreateSchedulerAndTargets,
    CreateSchedulerLog,
    generateSlug,
    getStoredParameterControlValues,
    GsheetExportProgress,
    isAppCreateScheduler,
    isChartCreateScheduler,
    isChartScheduler,
    isCreateSchedulerGoogleChatTarget,
    isCreateSchedulerMsTeamsTarget,
    isCreateSchedulerSlackTarget,
    isDashboardCreateScheduler,
    isDashboardScheduler,
    isEmailTarget,
    isGoogleChatTarget,
    isMsTeamsTarget,
    isSlackTarget,
    isSqlChartScheduler,
    isUpdateSchedulerEmailTarget,
    isUpdateSchedulerGoogleChatTarget,
    isUpdateSchedulerMsTeamsTarget,
    isUpdateSchedulerSlackTarget,
    KnexPaginateArgs,
    KnexPaginatedData,
    LogCounts,
    NotFoundError,
    ParameterError,
    Scheduler,
    SCHEDULER_TASKS,
    SchedulerAndTargets,
    SchedulerBase,
    SchedulerEmailTarget,
    SchedulerFormat,
    SchedulerGoogleChatTarget,
    SchedulerJobStatus,
    SchedulerLog,
    SchedulerMsTeamsTarget,
    SchedulerResourceType,
    SchedulerRun,
    SchedulerRunLog,
    SchedulerRunLogsResponse,
    SchedulerRunStatus,
    SchedulerSlackTarget,
    SchedulerTaskName,
    SchedulerWithLogs,
    UnexpectedServerError,
    UpdateSchedulerAndTargets,
    UserSchedulersSummary,
    type SchedulerCronUpdate,
    type SchedulerPauseNotice,
} from '@lightdash/common';
import { getSchedule, stringToArray } from 'cron-converter';
import { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { DatabaseError } from 'pg';
import { AppsTableName } from '../../database/entities/apps';
import { DashboardsTableName } from '../../database/entities/dashboards';
import { OrganizationTableName } from '../../database/entities/organizations';
import { ProjectTableName } from '../../database/entities/projects';
import { SavedChartsTableName } from '../../database/entities/savedCharts';
import { SavedSqlTableName } from '../../database/entities/savedSql';
import {
    isAppSchedulerDb,
    isChartSchedulerDb,
    isDashboardSchedulerDb,
    isSqlChartSchedulerDb,
    SchedulerDb,
    SchedulerEmailTargetDb,
    SchedulerEmailTargetTableName,
    SchedulerGoogleChatTargetDb,
    SchedulerGoogleChatTargetTableName,
    SchedulerInsert,
    SchedulerLogDb,
    SchedulerLogTableName,
    SchedulerMsTeamsTargetDb,
    SchedulerMsTeamsTargetTableName,
    SchedulerSlackTargetDb,
    SchedulerSlackTargetTableName,
    SchedulerTableName,
} from '../../database/entities/scheduler';
import { SpaceTableName } from '../../database/entities/spaces';
import { UserTableName } from '../../database/entities/users';
import KnexPaginate from '../../database/pagination';
import { ServiceAccountsTableName } from '../../ee/database/entities/serviceAccounts';
import {
    logDeliveryChange,
    type DeliveryChangeActor,
    type DeliveryChangeContext,
} from '../../scheduler/deliveryAudit';
import { SheetsFailureAction } from '../../scheduler/SchedulerDeliveryError';
import { enqueueSheetsFailureNotice } from '../../scheduler/SheetsFailureNoticeQueue';
import { validateSchedulerWebhookTargets } from '../../utils/schedulerWebhookValidation';

type SelectScheduler = SchedulerDb & {
    created_by_name: string | null;
    saved_chart_name: string | null;
    dashboard_name: string | null;
    saved_sql_name: string | null;
    app_name: string | null;
    project_uuid?: string | null;
    project_name?: string | null;
    project_scheduler_timezone?: string | null;
};

type ConsecutiveFailures = { error: string; threshold: number };

type SchedulerModelArguments = {
    database: Knex;
};

const statusOrder = [
    SchedulerJobStatus.ERROR,
    SchedulerJobStatus.COMPLETED,
    SchedulerJobStatus.STARTED,
    SchedulerJobStatus.SCHEDULED,
].map((s) => s.toString());

const LIKE_ESCAPE_CHAR = '\\';

const escapeLikeWildcards = (value: string): string =>
    value
        .split(LIKE_ESCAPE_CHAR)
        .join(`${LIKE_ESCAPE_CHAR}${LIKE_ESCAPE_CHAR}`)
        .split('%')
        .join(`${LIKE_ESCAPE_CHAR}%`)
        .split('_')
        .join(`${LIKE_ESCAPE_CHAR}_`);

export class SchedulerModel {
    private database: Knex;

    constructor(args: SchedulerModelArguments) {
        this.database = args.database;
    }

    static convertScheduler(scheduler: SelectScheduler): Scheduler {
        const base: SchedulerBase = {
            schedulerUuid: scheduler.scheduler_uuid,
            slug: scheduler.slug ?? '',
            name: scheduler.name,
            message: scheduler.message,
            createdAt: scheduler.created_at,
            updatedAt: scheduler.updated_at,
            createdBy: scheduler.created_by,
            createdByName: scheduler.created_by_name,
            cron: scheduler.cron,
            timezone: scheduler.timezone ?? undefined,
            projectSchedulerTimezone:
                scheduler.project_scheduler_timezone ?? undefined,
            savedChartUuid: scheduler.saved_chart_uuid,
            savedChartName: scheduler.saved_chart_name,
            dashboardUuid: scheduler.dashboard_uuid,
            dashboardName: scheduler.dashboard_name,
            savedSqlUuid: scheduler.saved_sql_uuid,
            savedSqlName: scheduler.saved_sql_name,
            appUuid: scheduler.app_uuid,
            appName: scheduler.app_name,
            format: scheduler.format,
            options: scheduler.options,
            thresholds: scheduler.thresholds ?? undefined,
            enabled: scheduler.enabled,
            ...(scheduler.automatically_disabled_reason &&
                !scheduler.enabled && {
                    automaticallyDisabledReason:
                        scheduler.automatically_disabled_reason,
                }),
            notificationFrequency:
                scheduler.notification_frequency ?? undefined,
            includeLinks: scheduler.include_links,
            plainTextEmail: scheduler.plain_text_email,
            useCachedResults: scheduler.use_cached_results,
            projectUuid: scheduler.project_uuid ?? undefined,
            projectName: scheduler.project_name ?? undefined,
        };

        // Discriminate by resource FK so `filters` is narrowed to the shape
        // stored for that resource type (no shape-sniffing, no casts).
        if (isDashboardSchedulerDb(scheduler)) {
            return {
                ...base,
                savedChartUuid: null,
                dashboardUuid: scheduler.dashboard_uuid,
                savedSqlUuid: null,
                appUuid: null,
                filters: scheduler.filters ?? undefined,
                parameters: scheduler.parameters ?? undefined,
                parameterControlValues:
                    scheduler.parameter_control_values ?? undefined,
                customViewportWidth:
                    scheduler.custom_viewport_width ?? undefined,
                selectedTabs: scheduler.selected_tabs,
            };
        }
        if (isChartSchedulerDb(scheduler)) {
            return {
                ...base,
                savedChartUuid: scheduler.saved_chart_uuid,
                dashboardUuid: null,
                savedSqlUuid: null,
                appUuid: null,
                filters: scheduler.filters ?? undefined,
                parameters: scheduler.parameters ?? undefined,
            };
        }
        if (isSqlChartSchedulerDb(scheduler)) {
            return {
                ...base,
                savedChartUuid: null,
                dashboardUuid: null,
                savedSqlUuid: scheduler.saved_sql_uuid,
                appUuid: null,
            };
        }
        if (isAppSchedulerDb(scheduler)) {
            return {
                ...base,
                savedChartUuid: null,
                dashboardUuid: null,
                savedSqlUuid: null,
                appUuid: scheduler.app_uuid,
                appState: scheduler.app_state ?? undefined,
            };
        }
        throw new UnexpectedServerError(
            `Scheduler ${scheduler.scheduler_uuid} has no resource reference`,
        );
    }

    // Serialize a value for a JSONB column. Stringify (not raw object) so JS
    // arrays aren't coerced to Postgres array literals.
    private static toJsonColumn(value: unknown): string | null {
        return value ? JSON.stringify(value) : null;
    }

    // Build the row to insert, choosing the resource FK and overrides by
    // scheduler type. Only dashboard/chart schedulers carry filter & parameter
    // overrides; only dashboards carry viewport width & selected tabs.
    private static toSchedulerInsert(
        newScheduler: CreateSchedulerAndTargets,
        projectUuid: string,
        slug: string,
    ): SchedulerInsert {
        const common = {
            project_uuid: projectUuid,
            slug,
            name: newScheduler.name,
            message: newScheduler.message,
            format: newScheduler.format,
            created_by: newScheduler.createdBy,
            cron: newScheduler.cron,
            timezone: newScheduler.timezone ?? null,
            updated_at: new Date(),
            options: newScheduler.options,
            thresholds: SchedulerModel.toJsonColumn(newScheduler.thresholds),
            enabled: true,
            notification_frequency: newScheduler.notificationFrequency || null,
            include_links: newScheduler.includeLinks !== false,
            plain_text_email: newScheduler.plainTextEmail === true,
            use_cached_results: newScheduler.useCachedResults === true,
        };

        if (isDashboardCreateScheduler(newScheduler)) {
            return {
                ...common,
                saved_chart_uuid: null,
                dashboard_uuid: newScheduler.dashboardUuid,
                saved_sql_uuid: null,
                app_uuid: null,
                filters: SchedulerModel.toJsonColumn(newScheduler.filters),
                parameters: SchedulerModel.toJsonColumn(
                    newScheduler.parameters,
                ),
                parameter_control_values: SchedulerModel.toJsonColumn(
                    getStoredParameterControlValues(
                        newScheduler.parameterControlValues,
                    ),
                ),
                custom_viewport_width: newScheduler.customViewportWidth ?? null,
                selected_tabs: newScheduler.selectedTabs ?? null,
                app_state: null,
            };
        }
        if (isChartCreateScheduler(newScheduler)) {
            return {
                ...common,
                saved_chart_uuid: newScheduler.savedChartUuid,
                dashboard_uuid: null,
                saved_sql_uuid: null,
                app_uuid: null,
                filters: SchedulerModel.toJsonColumn(newScheduler.filters),
                parameters: SchedulerModel.toJsonColumn(
                    newScheduler.parameters,
                ),
                parameter_control_values: null,
                custom_viewport_width: null,
                selected_tabs: null,
                app_state: null,
            };
        }
        if (isSqlChartScheduler(newScheduler)) {
            return {
                ...common,
                saved_chart_uuid: null,
                dashboard_uuid: null,
                saved_sql_uuid: newScheduler.savedSqlUuid,
                app_uuid: null,
                filters: null,
                parameters: null,
                parameter_control_values: null,
                custom_viewport_width: null,
                selected_tabs: null,
                app_state: null,
            };
        }
        if (isAppCreateScheduler(newScheduler)) {
            return {
                ...common,
                saved_chart_uuid: null,
                dashboard_uuid: null,
                saved_sql_uuid: null,
                app_uuid: newScheduler.appUuid,
                filters: null,
                parameters: null,
                parameter_control_values: null,
                custom_viewport_width: null,
                selected_tabs: null,
                app_state: SchedulerModel.toJsonColumn(newScheduler.appState),
            };
        }
        throw new UnexpectedServerError(
            'Cannot create scheduler without a resource reference',
        );
    }

    private static async getSchedulerProjectUuid(
        trx: Knex.Transaction,
        scheduler: CreateSchedulerAndTargets,
    ): Promise<string> {
        let result: { project_uuid: string } | undefined;
        if (isChartCreateScheduler(scheduler)) {
            result = await trx(SavedChartsTableName)
                .select<{ project_uuid: string }>(
                    `${ProjectTableName}.project_uuid`,
                )
                .leftJoin(
                    DashboardsTableName,
                    `${DashboardsTableName}.dashboard_uuid`,
                    `${SavedChartsTableName}.dashboard_uuid`,
                )
                .join(SpaceTableName, function joinChartSpace() {
                    this.on(
                        `${SpaceTableName}.space_id`,
                        '=',
                        `${SavedChartsTableName}.space_id`,
                    ).orOn(
                        `${SpaceTableName}.space_id`,
                        '=',
                        `${DashboardsTableName}.space_id`,
                    );
                })
                .join(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .where(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    scheduler.savedChartUuid,
                )
                .first();
        } else if (isDashboardCreateScheduler(scheduler)) {
            result = await trx(DashboardsTableName)
                .select<{ project_uuid: string }>(
                    `${ProjectTableName}.project_uuid`,
                )
                .join(
                    SpaceTableName,
                    `${SpaceTableName}.space_id`,
                    `${DashboardsTableName}.space_id`,
                )
                .join(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .where(
                    `${DashboardsTableName}.dashboard_uuid`,
                    scheduler.dashboardUuid,
                )
                .first();
        } else if (isSqlChartScheduler(scheduler)) {
            result = await trx(SavedSqlTableName)
                .select<{ project_uuid: string }>('project_uuid')
                .where('saved_sql_uuid', scheduler.savedSqlUuid)
                .first();
        } else if (isAppCreateScheduler(scheduler)) {
            result = await trx(AppsTableName)
                .select<{ project_uuid: string }>('project_uuid')
                .where('app_id', scheduler.appUuid)
                .first();
        }
        if (!result) {
            throw new UnexpectedServerError(
                'Cannot resolve the project for the scheduled delivery resource',
            );
        }
        return result.project_uuid;
    }

    private static async getCreateSlug(
        trx: Knex.Transaction,
        scheduler: CreateSchedulerAndTargets,
    ): Promise<{ projectUuid: string; slug: string }> {
        const projectUuid = await SchedulerModel.getSchedulerProjectUuid(
            trx,
            scheduler,
        );
        const requestedSlug = scheduler.slug;
        const baseSlug = (requestedSlug ?? generateSlug(scheduler.name)).slice(
            0,
            240,
        );

        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(baseSlug)) {
            throw new ParameterError(
                `Invalid scheduled delivery slug: ${baseSlug}`,
            );
        }

        await trx.raw('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
            3,
            `${projectUuid}:${baseSlug}`,
        ]);

        if (requestedSlug) {
            return { projectUuid, slug: baseSlug };
        }

        const matchingSlugs = await trx(SchedulerTableName)
            .select('slug')
            .where('project_uuid', projectUuid)
            .where('slug', 'like', `${baseSlug}%`)
            .pluck<string>('slug');
        let slug = baseSlug;
        let suffix = 1;
        while (matchingSlugs.includes(slug)) {
            slug = `${baseSlug}-${suffix}`;
            suffix += 1;
        }
        return { projectUuid, slug };
    }

    static convertSlackTarget(
        scheduler: SchedulerSlackTargetDb,
    ): SchedulerSlackTarget {
        return {
            schedulerSlackTargetUuid: scheduler.scheduler_slack_target_uuid,
            createdAt: scheduler.created_at,
            updatedAt: scheduler.updated_at,
            schedulerUuid: scheduler.scheduler_uuid,
            channel: scheduler.channel,
        };
    }

    static convertEmailTarget(
        scheduler: SchedulerEmailTargetDb,
    ): SchedulerEmailTarget {
        return {
            schedulerEmailTargetUuid: scheduler.scheduler_email_target_uuid,
            createdAt: scheduler.created_at,
            updatedAt: scheduler.updated_at,
            schedulerUuid: scheduler.scheduler_uuid,
            recipient: scheduler.recipient,
        };
    }

    static convertMsTeamsTarget(
        scheduler: SchedulerMsTeamsTargetDb,
    ): SchedulerMsTeamsTarget {
        return {
            schedulerMsTeamsTargetUuid: scheduler.scheduler_msteams_target_uuid,
            createdAt: scheduler.created_at,
            updatedAt: scheduler.updated_at,
            schedulerUuid: scheduler.scheduler_uuid,
            webhook: scheduler.webhook,
        };
    }

    static convertGoogleChatTarget(
        scheduler: SchedulerGoogleChatTargetDb,
    ): SchedulerGoogleChatTarget {
        return {
            schedulerGoogleChatTargetUuid:
                scheduler.scheduler_google_chat_target_uuid,
            createdAt: scheduler.created_at,
            updatedAt: scheduler.updated_at,
            schedulerUuid: scheduler.scheduler_uuid,
            googleChatWebhook: scheduler.webhook,
        };
    }

    static getSlackChannels(
        targets: (
            | SchedulerSlackTarget
            | SchedulerEmailTarget
            | SchedulerMsTeamsTarget
            | SchedulerGoogleChatTarget
        )[],
    ): string[] {
        return targets.reduce<string[]>((acc, target) => {
            if (isSlackTarget(target)) {
                return [...acc, target.channel];
            }
            return acc;
        }, []);
    }

    static getBaseSchedulerQuery(db: Knex) {
        return db(SchedulerTableName)
            .select<SelectScheduler[]>(
                `${SchedulerTableName}.*`,
                db.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
                ),
                `${SavedChartsTableName}.name as saved_chart_name`,
                `${DashboardsTableName}.name as dashboard_name`,
                `${SavedSqlTableName}.name as saved_sql_name`,
                `${AppsTableName}.name as app_name`,
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(SavedSqlTableName, function nonDeletedSqlChartJoin() {
                this.on(
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(AppsTableName, function nonDeletedAppJoin() {
                this.on(
                    `${AppsTableName}.app_id`,
                    '=',
                    `${SchedulerTableName}.app_uuid`,
                ).andOnNull(`${AppsTableName}.deleted_at`);
            });
    }

    static getSchedulerListSelect(db: Knex) {
        return [
            `${SchedulerTableName}.*`,
            db.raw(
                `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
            ),
            `${SavedChartsTableName}.name as saved_chart_name`,
            `${DashboardsTableName}.name as dashboard_name`,
            `${SavedSqlTableName}.name as saved_sql_name`,
            `${AppsTableName}.name as app_name`,
            `${ProjectTableName}.name as project_name`,
            `${ProjectTableName}.scheduler_timezone as project_scheduler_timezone`,
            `${ProjectTableName}.organization_id as organization_id`,
        ];
    }

    private async getSchedulersWithTargets(
        schedulers: SelectScheduler[],
    ): Promise<SchedulerAndTargets[]> {
        const slackTargets = await this.database(SchedulerSlackTargetTableName)
            .select()
            .whereIn(
                `${SchedulerSlackTargetTableName}.scheduler_uuid`,
                schedulers.map((s) => s.scheduler_uuid),
            );
        const emailTargets = await this.database(SchedulerEmailTargetTableName)
            .select()
            .whereIn(
                `${SchedulerEmailTargetTableName}.scheduler_uuid`,
                schedulers.map((s) => s.scheduler_uuid),
            );
        const msTeamsTargets = await this.database(
            SchedulerMsTeamsTargetTableName,
        )
            .select()
            .whereIn(
                `${SchedulerMsTeamsTargetTableName}.scheduler_uuid`,
                schedulers.map((s) => s.scheduler_uuid),
            );
        const googleChatTargets = await this.database(
            SchedulerGoogleChatTargetTableName,
        )
            .select()
            .whereIn(
                `${SchedulerGoogleChatTargetTableName}.scheduler_uuid`,
                schedulers.map((s) => s.scheduler_uuid),
            );
        const targets = [
            ...slackTargets.map(SchedulerModel.convertSlackTarget),
            ...emailTargets.map(SchedulerModel.convertEmailTarget),
            ...msTeamsTargets.map(SchedulerModel.convertMsTeamsTarget),
            ...googleChatTargets.map(SchedulerModel.convertGoogleChatTarget),
        ];

        return schedulers.map((scheduler) => ({
            ...SchedulerModel.convertScheduler(scheduler),
            targets: targets.filter(
                (target) => target.schedulerUuid === scheduler.scheduler_uuid,
            ),
        }));
    }

    async getAllSchedulers(): Promise<SchedulerAndTargets[]> {
        // `service_accounts` is an EE-only table, absent in unlicensed
        // deployments, so only reference it when it actually exists.
        // `to_regclass` returns NULL for a missing table instead of erroring.
        const [row] = await this.database.select<
            { has_service_accounts: boolean }[]
        >(
            this.database.raw(
                'to_regclass(?) is not null as has_service_accounts',
                [ServiceAccountsTableName],
            ),
        );
        const hasServiceAccounts = row?.has_service_accounts ?? false;
        const schedulers = SchedulerModel.getBaseSchedulerQuery(this.database)
            .where(`${SchedulerTableName}.enabled`, true)
            .where(function activeUserOrServiceAccount() {
                // Human creators run only while their account is active.
                void this.where(`${UserTableName}.is_active`, true);
                // Service accounts are backed by an always-inactive internal
                // user, so gate them on the service account still existing
                // and not being expired instead — deleting the account
                // (tombstone) or letting it expire stops delivery.
                if (hasServiceAccounts) {
                    void this.orWhereExists(function usableServiceAccount() {
                        void this.select('*')
                            .from(ServiceAccountsTableName)
                            .whereRaw(
                                `${ServiceAccountsTableName}.service_account_user_uuid = ${SchedulerTableName}.created_by`,
                            )
                            .whereRaw(
                                `(${ServiceAccountsTableName}.expires_at is null or ${ServiceAccountsTableName}.expires_at > now())`,
                            );
                    });
                }
            });
        return this.getSchedulersWithTargets(await schedulers);
    }

    async getSchedulers({
        projectUuid,
        organizationUuid,
        paginateArgs,
        searchQuery,
        sort,
        filters,
    }: {
        projectUuid?: string;
        organizationUuid: string;
        paginateArgs?: KnexPaginateArgs;
        searchQuery?: string;
        sort?: { column: string; direction: 'asc' | 'desc' };
        filters?: {
            createdByUserUuids?: string[];
            formats?: string[];
            resourceType?: 'chart' | 'dashboard' | 'sqlChart' | 'app';
            resourceUuids?: string[];
            destinations?: string[];
            needsAttention?: boolean;
            enabled?: boolean;
        };
    }): Promise<KnexPaginatedData<SchedulerAndTargets[]>> {
        // Resolve organization_id once — used to scope all sub-queries
        const orgRow = await this.database(OrganizationTableName)
            .select('organization_id')
            .where('organization_uuid', organizationUuid)
            .first();
        if (!orgRow) {
            throw new NotFoundError('Organization not found');
        }
        const { organization_id: organizationId } = orgRow;

        let baseQuery = this.database(SchedulerTableName)
            .select<SelectScheduler[]>(
                ...SchedulerModel.getSchedulerListSelect(this.database),
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(SavedSqlTableName, function nonDeletedSqlChartJoin() {
                this.on(
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(AppsTableName, function nonDeletedAppJoin() {
                this.on(
                    `${AppsTableName}.app_id`,
                    '=',
                    `${SchedulerTableName}.app_uuid`,
                ).andOnNull(`${AppsTableName}.deleted_at`);
            });
        // Apply search query if present
        const trimmedSearchQuery = searchQuery?.trim();
        if (trimmedSearchQuery) {
            baseQuery = baseQuery.whereRaw(
                `:column: ILIKE :searchQuery ESCAPE '${LIKE_ESCAPE_CHAR}'`,
                {
                    column: `${SchedulerTableName}.name`,
                    searchQuery: `%${escapeLikeWildcards(trimmedSearchQuery)}%`,
                },
            );
        }

        if (filters?.enabled !== undefined) {
            baseQuery = baseQuery.where(
                `${SchedulerTableName}.enabled`,
                filters.enabled,
            );
        }

        if (filters?.needsAttention) {
            baseQuery = baseQuery
                .where(`${SchedulerTableName}.enabled`, false)
                .whereNotNull(
                    `${SchedulerTableName}.automatically_disabled_reason`,
                );
        }

        if (
            filters?.createdByUserUuids &&
            filters.createdByUserUuids.length > 0
        ) {
            baseQuery = baseQuery.whereIn(
                `${SchedulerTableName}.created_by`,
                filters.createdByUserUuids,
            );
        }

        if (filters?.formats && filters.formats.length > 0) {
            baseQuery = baseQuery.whereIn(
                `${SchedulerTableName}.format`,
                filters.formats,
            );
        }

        if (filters?.destinations && filters.destinations.length > 0) {
            baseQuery = baseQuery.where((builder) => {
                let isFirst = true;
                const destinations = filters.destinations!;

                if (destinations.includes('email')) {
                    if (isFirst) {
                        void builder.whereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerEmailTargetTableName)
                                .whereRaw(
                                    `${SchedulerEmailTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                        isFirst = false;
                    } else {
                        void builder.orWhereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerEmailTargetTableName)
                                .whereRaw(
                                    `${SchedulerEmailTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                    }
                }

                if (destinations.includes('slack')) {
                    if (isFirst) {
                        void builder.whereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerSlackTargetTableName)
                                .whereRaw(
                                    `${SchedulerSlackTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                        isFirst = false;
                    } else {
                        void builder.orWhereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerSlackTargetTableName)
                                .whereRaw(
                                    `${SchedulerSlackTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                    }
                }

                if (destinations.includes('msteams')) {
                    if (isFirst) {
                        void builder.whereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerMsTeamsTargetTableName)
                                .whereRaw(
                                    `${SchedulerMsTeamsTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                        isFirst = false;
                    } else {
                        void builder.orWhereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerMsTeamsTargetTableName)
                                .whereRaw(
                                    `${SchedulerMsTeamsTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                    }
                }
                if (destinations.includes('googlechat')) {
                    if (isFirst) {
                        void builder.whereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerGoogleChatTargetTableName)
                                .whereRaw(
                                    `${SchedulerGoogleChatTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                        isFirst = false;
                    } else {
                        void builder.orWhereExists((subQuery) => {
                            void subQuery
                                .select('*')
                                .from(SchedulerGoogleChatTargetTableName)
                                .whereRaw(
                                    `${SchedulerGoogleChatTargetTableName}.scheduler_uuid = ${SchedulerTableName}.scheduler_uuid`,
                                );
                        });
                    }
                }
            });
        }

        const dashboardChartsJoinTable = 'dashboard_charts';

        // Create a union of two queries: one for saved charts and one for dashboards
        let schedulerCharts = baseQuery
            .clone()
            .whereNotNull(`${SchedulerTableName}.saved_chart_uuid`);

        let schedulerDashboards = baseQuery
            .clone()
            .whereNotNull(`${SchedulerTableName}.dashboard_uuid`);

        let schedulerSqlCharts = baseQuery
            .clone()
            .whereNotNull(`${SchedulerTableName}.saved_sql_uuid`);

        let schedulerApps = baseQuery
            .clone()
            .whereNotNull(`${SchedulerTableName}.app_uuid`);

        schedulerCharts = schedulerCharts
            // Join to get the dashboard that the chart belongs to (if any)
            .leftJoin(
                { [dashboardChartsJoinTable]: DashboardsTableName },
                function nonDeletedDashboardJoin() {
                    this.on(
                        `${dashboardChartsJoinTable}.dashboard_uuid`,
                        '=',
                        `${SavedChartsTableName}.dashboard_uuid`,
                    ).andOnNull(`${dashboardChartsJoinTable}.deleted_at`);
                },
            )
            .innerJoin(SpaceTableName, function joinSpaces() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${dashboardChartsJoinTable}.space_id`,
                ).orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                );
            })
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            );

        schedulerDashboards = schedulerDashboards
            .leftJoin(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${DashboardsTableName}.space_id`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            );

        schedulerSqlCharts = schedulerSqlCharts
            .leftJoin(SpaceTableName, function joinSpaces() {
                this.on(
                    `${SpaceTableName}.space_uuid`,
                    '=',
                    `${SavedSqlTableName}.space_uuid`,
                ).andOnNull(`${SpaceTableName}.deleted_at`);
            })
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            );

        // Apps reference project_uuid directly — join straight to projects.
        schedulerApps = schedulerApps.leftJoin(
            ProjectTableName,
            `${ProjectTableName}.project_uuid`,
            `${AppsTableName}.project_uuid`,
        );

        // Exclude schedulers for content in deleted spaces
        schedulerCharts = schedulerCharts.whereNull(
            `${SpaceTableName}.deleted_at`,
        );
        schedulerDashboards = schedulerDashboards.whereNull(
            `${SpaceTableName}.deleted_at`,
        );

        // Apply resource type filter
        const noResults = this.database.raw('1 = 0');
        if (filters?.resourceType === 'chart') {
            schedulerDashboards = schedulerDashboards.where(noResults);
            schedulerSqlCharts = schedulerSqlCharts.where(noResults);
            schedulerApps = schedulerApps.where(noResults);
        } else if (filters?.resourceType === 'sqlChart') {
            schedulerCharts = schedulerCharts.where(noResults);
            schedulerDashboards = schedulerDashboards.where(noResults);
            schedulerApps = schedulerApps.where(noResults);
        } else if (filters?.resourceType === 'dashboard') {
            schedulerCharts = schedulerCharts.where(noResults);
            schedulerSqlCharts = schedulerSqlCharts.where(noResults);
            schedulerApps = schedulerApps.where(noResults);
        } else if (filters?.resourceType === 'app') {
            schedulerCharts = schedulerCharts.where(noResults);
            schedulerDashboards = schedulerDashboards.where(noResults);
            schedulerSqlCharts = schedulerSqlCharts.where(noResults);
        }

        // Apply resource UUID filter
        if (filters?.resourceUuids && filters.resourceUuids.length > 0) {
            schedulerCharts = schedulerCharts.whereIn(
                `${SchedulerTableName}.saved_chart_uuid`,
                filters.resourceUuids,
            );
            schedulerDashboards = schedulerDashboards.whereIn(
                `${SchedulerTableName}.dashboard_uuid`,
                filters.resourceUuids,
            );
            schedulerSqlCharts = schedulerSqlCharts.whereIn(
                `${SchedulerTableName}.saved_sql_uuid`,
                filters.resourceUuids,
            );
            schedulerApps = schedulerApps.whereIn(
                `${SchedulerTableName}.app_uuid`,
                filters.resourceUuids,
            );
        }

        // Combine all content-type queries, then scope to the caller's
        // organization on the outer query. This ensures any new scheduler
        // content type added to the union is automatically org-scoped.
        let query = this.database
            .select<SelectScheduler[]>('*')
            .from(
                schedulerCharts
                    .unionAll(schedulerDashboards)
                    .unionAll(schedulerSqlCharts)
                    .unionAll(schedulerApps)
                    .as('schedulers'),
            )
            .where('organization_id', organizationId);

        if (projectUuid) {
            query = query.where('project_uuid', projectUuid);
        }

        // Apply sorting if present, default to name asc
        if (sort && sort.column && sort.direction) {
            query = query.orderBy(sort.column, sort.direction);
        } else {
            query = query.orderBy([
                {
                    column: `name`,
                    order: 'asc',
                },
                {
                    column: `created_at`,
                    order: 'asc',
                },
            ]);
        }

        // Paginate the results
        const { pagination, data } = await KnexPaginate.paginate(
            query,
            paginateArgs,
        );

        return {
            pagination,
            data: await this.getSchedulersWithTargets(
                data as SelectScheduler[],
            ),
        };
    }

    async getChartSchedulers(
        savedChartUuid: string,
    ): Promise<SchedulerAndTargets[]> {
        const schedulers = SchedulerModel.getBaseSchedulerQuery(this.database)
            .where(`${SchedulerTableName}.saved_chart_uuid`, savedChartUuid)
            .orderBy([
                {
                    column: 'name',
                    order: 'asc',
                },
                {
                    column: 'created_at',
                    order: 'asc',
                },
            ]);
        return this.getSchedulersWithTargets(await schedulers);
    }

    async findSchedulerByProjectSlug(
        projectUuid: string,
        slug: string,
    ): Promise<SchedulerAndTargets | null> {
        const [scheduler] = await SchedulerModel.getBaseSchedulerQuery(
            this.database,
        )
            .where(`${SchedulerTableName}.project_uuid`, projectUuid)
            .where(`${SchedulerTableName}.slug`, slug);
        if (!scheduler) return null;
        const [schedulerWithTargets] = await this.getSchedulersWithTargets([
            scheduler,
        ]);
        return schedulerWithTargets;
    }

    async getDashboardSchedulers(
        dashboardUuid: string,
    ): Promise<SchedulerAndTargets[]> {
        const schedulers = SchedulerModel.getBaseSchedulerQuery(this.database)
            .where(`${SchedulerTableName}.dashboard_uuid`, dashboardUuid)
            .orderBy([
                {
                    column: 'name',
                    order: 'asc',
                },
                {
                    column: 'created_at',
                    order: 'asc',
                },
            ]);
        return this.getSchedulersWithTargets(await schedulers);
    }

    async getSqlChartSchedulers(
        savedSqlUuid: string,
        createdByUserUuid?: string,
    ): Promise<SchedulerAndTargets[]> {
        let schedulers = SchedulerModel.getBaseSchedulerQuery(this.database)
            .where(`${SchedulerTableName}.saved_sql_uuid`, savedSqlUuid)
            .orderBy([
                {
                    column: 'name',
                    order: 'asc',
                },
                {
                    column: 'created_at',
                    order: 'asc',
                },
            ]);
        if (createdByUserUuid) {
            schedulers = schedulers.where(
                `${SchedulerTableName}.created_by`,
                createdByUserUuid,
            );
        }
        return this.getSchedulersWithTargets(await schedulers);
    }

    async getAppSchedulers(
        appUuid: string,
        createdByUserUuid?: string,
    ): Promise<SchedulerAndTargets[]> {
        let schedulers = SchedulerModel.getBaseSchedulerQuery(this.database)
            .where(`${SchedulerTableName}.app_uuid`, appUuid)
            .orderBy([
                {
                    column: 'name',
                    order: 'asc',
                },
                {
                    column: 'created_at',
                    order: 'asc',
                },
            ]);
        if (createdByUserUuid) {
            schedulers = schedulers.where(
                `${SchedulerTableName}.created_by`,
                createdByUserUuid,
            );
        }
        return this.getSchedulersWithTargets(await schedulers);
    }

    async getScheduler(schedulerUuid: string): Promise<Scheduler> {
        const [scheduler] = await SchedulerModel.getBaseSchedulerQuery(
            this.database,
        ).where(`${SchedulerTableName}.scheduler_uuid`, schedulerUuid);
        if (!scheduler) {
            throw new NotFoundError('Scheduler not found');
        }
        return SchedulerModel.convertScheduler(scheduler);
    }

    async getSchedulerAndTargets(
        schedulerUuid: string,
        database = this.database,
    ): Promise<SchedulerAndTargets> {
        const [scheduler] = await SchedulerModel.getBaseSchedulerQuery(database)
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_uuid`,
                `${SchedulerTableName}.project_uuid`,
            )
            .select(
                `${ProjectTableName}.scheduler_timezone as project_scheduler_timezone`,
            )
            .where(`${SchedulerTableName}.scheduler_uuid`, schedulerUuid);
        if (!scheduler) {
            throw new NotFoundError('Scheduler not found');
        }
        const slackTargets = await database(SchedulerSlackTargetTableName)
            .select()
            .where(
                `${SchedulerSlackTargetTableName}.scheduler_uuid`,
                schedulerUuid,
            );
        const emailTargets = await database(SchedulerEmailTargetTableName)
            .select()
            .where(
                `${SchedulerEmailTargetTableName}.scheduler_uuid`,
                schedulerUuid,
            );
        const msTeamsTargets = await database(SchedulerMsTeamsTargetTableName)
            .select()
            .where(
                `${SchedulerMsTeamsTargetTableName}.scheduler_uuid`,
                schedulerUuid,
            );
        const googleChatTargets = await database(
            SchedulerGoogleChatTargetTableName,
        )
            .select()
            .where(
                `${SchedulerGoogleChatTargetTableName}.scheduler_uuid`,
                schedulerUuid,
            );

        const targets = [
            ...slackTargets.map(SchedulerModel.convertSlackTarget),
            ...emailTargets.map(SchedulerModel.convertEmailTarget),
            ...msTeamsTargets.map(SchedulerModel.convertMsTeamsTarget),
            ...googleChatTargets.map(SchedulerModel.convertGoogleChatTarget),
        ];

        return {
            ...SchedulerModel.convertScheduler(scheduler),
            targets,
        };
    }

    async createScheduler(
        newScheduler: CreateSchedulerAndTargets,
    ): Promise<SchedulerAndTargets> {
        await validateSchedulerWebhookTargets(newScheduler.targets);

        const schedulerUuid = await this.database.transaction(async (trx) => {
            const { projectUuid, slug } = await SchedulerModel.getCreateSlug(
                trx,
                newScheduler,
            );
            const [scheduler] = await trx(SchedulerTableName)
                .insert(
                    SchedulerModel.toSchedulerInsert(
                        newScheduler,
                        projectUuid,
                        slug,
                    ),
                )
                .returning('*');
            const targetPromises = newScheduler.targets.map(async (target) => {
                if (isCreateSchedulerSlackTarget(target)) {
                    return trx(SchedulerSlackTargetTableName).insert({
                        scheduler_uuid: scheduler.scheduler_uuid,
                        channel: target.channel,
                        updated_at: new Date(),
                    });
                }
                if (isCreateSchedulerMsTeamsTarget(target)) {
                    return trx(SchedulerMsTeamsTargetTableName).insert({
                        scheduler_uuid: scheduler.scheduler_uuid,
                        webhook: target.webhook,
                        updated_at: new Date(),
                    });
                }
                if (isCreateSchedulerGoogleChatTarget(target)) {
                    return trx(SchedulerGoogleChatTargetTableName).insert({
                        scheduler_uuid: scheduler.scheduler_uuid,
                        webhook: target.googleChatWebhook,
                        updated_at: new Date(),
                    });
                }

                return trx(SchedulerEmailTargetTableName).insert({
                    scheduler_uuid: scheduler.scheduler_uuid,
                    recipient: target.recipient,
                    updated_at: new Date(),
                });
            });

            await Promise.all(targetPromises);
            return scheduler.scheduler_uuid;
        });
        return this.getSchedulerAndTargets(schedulerUuid);
    }

    private static async removeFutureScheduledJobs(
        trx: Knex.Transaction,
        schedulerUuid: string,
    ): Promise<void> {
        // remove_job also alters locked jobs. Lock only future cron jobs we can remove.
        const { rows: removedJobs } = await trx.raw<{
            rows: Array<{ id: string }>;
        }>(
            `SELECT (graphile_worker.remove_job(pending.key)).id::text AS id
             FROM (
                 SELECT key FROM graphile_worker.jobs
                 WHERE key LIKE ? AND run_at > now()
                   AND payload->>'cronScheduledAt' IS NOT NULL
                   AND attempts = 0 AND locked_at IS NULL
                 FOR UPDATE SKIP LOCKED
             ) AS pending`,
            [`scheduler:${schedulerUuid}:%`],
        );
        await trx(SchedulerLogTableName)
            .where({
                scheduler_uuid: schedulerUuid,
                status: SchedulerJobStatus.SCHEDULED,
            })
            .whereIn(
                'job_id',
                removedJobs.map(({ id }) => id),
            )
            .delete();
    }

    private static async removeQueuedOwnerRuns(
        trx: Knex.Transaction,
        schedulerUuids: string[],
    ): Promise<void> {
        if (schedulerUuids.length === 0) return;
        const { rows: removedJobs } = await trx.raw<{
            rows: Array<{ id: string }>;
        }>(
            `SELECT (graphile_worker.remove_job(pending.key)).id::text AS id
             FROM (
                 SELECT key FROM graphile_worker.jobs
                 WHERE key LIKE ANY (?::text[])
                   AND payload->>'executionUserUuid' IS NULL
                   AND attempts = 0 AND locked_at IS NULL
                 FOR UPDATE SKIP LOCKED
             ) AS pending`,
            [schedulerUuids.map((uuid) => `scheduler:${uuid}:%`)],
        );
        await trx(SchedulerLogTableName)
            .whereIn('scheduler_uuid', schedulerUuids)
            .where('status', SchedulerJobStatus.SCHEDULED)
            .whereIn(
                'job_id',
                removedJobs.map(({ id }) => id),
            )
            .delete();
    }

    private static async consecutiveFailurePauseDecision(
        trx: Knex.Transaction,
        {
            schedulerUuid,
            projectUuid,
            scheduledTime,
            schedule,
            consecutiveFailures,
        }: {
            schedulerUuid: string;
            projectUuid: string;
            scheduledTime: Date;
            schedule: Pick<SchedulerDb, 'cron' | 'timezone' | 'updated_at'>;
            consecutiveFailures: ConsecutiveFailures;
        },
    ): Promise<SheetsFailureAction> {
        const timezone =
            schedule.timezone ??
            (
                await trx(ProjectTableName)
                    .where('project_uuid', projectUuid)
                    .first('scheduler_timezone')
            )?.scheduler_timezone;
        if (!timezone) return SheetsFailureAction.WARN_ONLY;
        let occurrences: Date[];
        try {
            const cron = getSchedule(
                stringToArray(schedule.cron),
                scheduledTime,
                timezone,
            );
            if (cron.next().toMillis() !== scheduledTime.getTime())
                return SheetsFailureAction.WARN_ONLY;
            occurrences = [
                scheduledTime,
                ...Array.from(
                    { length: consecutiveFailures.threshold - 1 },
                    () => cron.prev().toJSDate(),
                ),
            ];
        } catch {
            // Invalid or changed schedules cannot establish a consecutive streak.
            return SheetsFailureAction.WARN_ONLY;
        }
        const earliest = occurrences[occurrences.length - 1];
        if (earliest < schedule.updated_at)
            return SheetsFailureAction.WARN_ONLY;

        // The existing (scheduler_uuid, scheduled_time) index bounds this to recent cron runs.
        const outcomes = await trx(SchedulerLogTableName)
            .where({
                scheduler_uuid: schedulerUuid,
                task: SCHEDULER_TASKS.UPLOAD_GSHEETS,
            })
            .where('scheduled_time', '>=', earliest)
            .whereRaw("details->>'terminalScheduledRun' = 'true'")
            .groupBy('scheduled_time')
            .orderBy('scheduled_time', 'desc')
            .limit(occurrences.length)
            .select<Array<{ scheduled_time: Date; matches: boolean }>>(
                'scheduled_time',
                trx.raw(
                    "bool_and(status = ? AND (details->>'error') IS NOT DISTINCT FROM ?) AS matches",
                    [SchedulerJobStatus.ERROR, consecutiveFailures.error],
                ),
            );
        const latest = outcomes[0];
        if (
            latest &&
            (latest.scheduled_time > scheduledTime ||
                (latest.scheduled_time.getTime() === scheduledTime.getTime() &&
                    !latest.matches))
        )
            return SheetsFailureAction.IGNORE;
        if (
            !occurrences.every(
                (at, i) =>
                    outcomes[i]?.matches &&
                    outcomes[i].scheduled_time.getTime() === at.getTime(),
            )
        )
            return SheetsFailureAction.WARN_ONLY;
        return SheetsFailureAction.PAUSE_SYNC;
    }

    static async pauseSchedulersCreatedBy(
        trx: Knex.Transaction,
        {
            createdByUserUuid,
            reason,
            notifyUserUuid,
        }: {
            createdByUserUuid: string;
            reason: string;
            notifyUserUuid: string | null;
        },
    ): Promise<void> {
        const paused = await trx(SchedulerTableName)
            .where({ created_by: createdByUserUuid, enabled: true })
            .whereNull('deleted_at')
            .update({
                enabled: false,
                automatically_disabled_reason: reason,
                updated_at: new Date(),
            })
            .returning('scheduler_uuid');
        await SchedulerModel.removeQueuedOwnerRuns(
            trx,
            paused.map((scheduler) => scheduler.scheduler_uuid),
        );
        await paused.reduce<Promise<void>>(
            async (previous, { scheduler_uuid: schedulerUuid }) => {
                await previous;
                const notice: SchedulerPauseNotice = {
                    schedulerUuid,
                    event: {
                        type: 'deliveryPaused',
                        notificationId: randomUUID(),
                        reason,
                        recipientUserUuid: notifyUserUuid,
                        inAppMessage: reason,
                    },
                };
                await trx.raw(
                    'SELECT graphile_worker.add_job(?, ?::json, max_attempts => 6)',
                    [
                        SCHEDULER_TASKS.NOTIFY_SCHEDULER_PAUSE_IN_APP,
                        JSON.stringify(notice),
                    ],
                );
            },
            Promise.resolve(),
        );
    }

    async pauseDeliveryWithoutTargets(
        schedulerUuid: string,
        occurrenceTime: Date,
        database: Knex = this.database,
        audit?: DeliveryChangeContext,
    ): Promise<boolean> {
        const result = await database.transaction(async (trx) => {
            // Target edits lock the parent before modifying destination rows. Read targets
            // in a second statement so a concurrent edit that held the lock is visible.
            const schedule = await trx(SchedulerTableName)
                .where({ scheduler_uuid: schedulerUuid, enabled: true })
                .whereNull('deleted_at')
                .whereNot('format', SchedulerFormat.GSHEETS)
                .where('updated_at', '<=', occurrenceTime)
                .forUpdate()
                .first('thresholds');
            if (!schedule || schedule.thresholds?.length) return false;

            const empty = trx(SchedulerTableName).where(
                'scheduler_uuid',
                schedulerUuid,
            );
            for (const table of [
                SchedulerEmailTargetTableName,
                SchedulerSlackTargetTableName,
                SchedulerMsTeamsTargetTableName,
                SchedulerGoogleChatTargetTableName,
            ]) {
                void empty.whereNotExists(
                    trx(table).where('scheduler_uuid', schedulerUuid),
                );
            }

            const reason = 'The delivery has no recipients or destinations.';
            const paused = await empty.update({
                enabled: false,
                automatically_disabled_reason: reason,
                updated_at: new Date(),
            });
            if (!paused) return false;

            const notice: SchedulerPauseNotice = {
                schedulerUuid,
                event: {
                    type: 'deliveryPaused',
                    notificationId: randomUUID(),
                    reason,
                },
            };
            await SchedulerModel.removeFutureScheduledJobs(trx, schedulerUuid);
            await trx.raw(
                'SELECT graphile_worker.add_job(?, ?::json, max_attempts => 6)',
                [
                    SCHEDULER_TASKS.NOTIFY_SCHEDULER_PAUSE_IN_APP,
                    JSON.stringify(notice),
                ],
            );
            return audit
                ? this.getSchedulerAndTargets(schedulerUuid, trx)
                : true;
        });
        if (typeof result === 'boolean') return result;
        if (audit) {
            logDeliveryChange({
                ...audit,
                action: 'disabled',
                before: { ...result, enabled: true },
                after: result,
            });
        }
        return true;
    }

    async pauseScheduledSheetsForError({
        schedulerUuid,
        projectUuid,
        organizationUuid,
        ownerUuid,
        scheduledTime,
        reason,
        consecutiveFailures,
    }: {
        schedulerUuid: string;
        projectUuid: string;
        organizationUuid: string;
        ownerUuid: string;
        scheduledTime: Date;
        reason: string;
        consecutiveFailures?: ConsecutiveFailures;
    }): Promise<SheetsFailureAction> {
        const result = await this.database.transaction(async (trx) => {
            const activeSchedule = trx(SchedulerTableName)
                .where({
                    scheduler_uuid: schedulerUuid,
                    project_uuid: projectUuid,
                    created_by: ownerUuid,
                    format: SchedulerFormat.GSHEETS,
                    enabled: true,
                })
                .whereNull('deleted_at')
                .where('updated_at', '<=', scheduledTime)
                .whereExists(
                    trx(ProjectTableName)
                        .join(
                            OrganizationTableName,
                            `${OrganizationTableName}.organization_id`,
                            `${ProjectTableName}.organization_id`,
                        )
                        .where(`${ProjectTableName}.project_uuid`, projectUuid)
                        .where(
                            `${OrganizationTableName}.organization_uuid`,
                            organizationUuid,
                        ),
                );
            if (consecutiveFailures !== undefined) {
                const schedule = await activeSchedule
                    .clone()
                    .forUpdate()
                    .first('cron', 'timezone', 'updated_at');
                if (!schedule) return SheetsFailureAction.IGNORE;
                const decision =
                    await SchedulerModel.consecutiveFailurePauseDecision(trx, {
                        schedulerUuid,
                        projectUuid,
                        scheduledTime,
                        schedule,
                        consecutiveFailures,
                    });
                if (decision !== SheetsFailureAction.PAUSE_SYNC)
                    return decision;
            }
            const updated = await activeSchedule.update({
                enabled: false,
                automatically_disabled_reason: reason,
                updated_at: new Date(),
            });
            if (!updated) return SheetsFailureAction.IGNORE;
            await SchedulerModel.removeFutureScheduledJobs(trx, schedulerUuid);
            await enqueueSheetsFailureNotice(trx, {
                schedulerUuid,
                event: {
                    type: 'paused',
                    reason,
                    scheduledTime: scheduledTime.toISOString(),
                },
            });
            const after = await this.getSchedulerAndTargets(schedulerUuid, trx);
            return { after };
        });
        if (typeof result === 'string') return result;
        logDeliveryChange({
            action: 'disabled',
            actorUserUuid: null,
            organizationUuid,
            projectUuid,
            before: { ...result.after, enabled: true },
            after: result.after,
        });
        return SheetsFailureAction.PAUSE_SYNC;
    }

    async setSchedulerEnabled(
        schedulerUuid: string,
        enabled: boolean,
        automaticallyDisabledReason: string | null = null,
        audit?: DeliveryChangeContext,
    ): Promise<SchedulerAndTargets> {
        const snapshots = await this.database.transaction(async (trx) => {
            const [before] = audit
                ? await this.lockAuditSchedules(trx, [schedulerUuid])
                : [];
            const scheduler = trx(SchedulerTableName).where(
                'scheduler_uuid',
                schedulerUuid,
            );
            if (automaticallyDisabledReason !== null) {
                scheduler.andWhere('enabled', true);
            }
            const updatedAt = new Date();
            const [updated] = await scheduler
                .update({
                    enabled,
                    automatically_disabled_reason: enabled
                        ? null
                        : automaticallyDisabledReason,
                    updated_at: updatedAt,
                })
                .returning('format');
            if (
                !enabled &&
                automaticallyDisabledReason &&
                updated?.format === SchedulerFormat.GSHEETS
            ) {
                await enqueueSheetsFailureNotice(trx, {
                    schedulerUuid,
                    event: {
                        type: 'paused',
                        reason: automaticallyDisabledReason,
                        scheduledTime: updatedAt.toISOString(),
                    },
                });
            }
            return (
                before && {
                    before,
                    after: await this.getSchedulerAndTargets(
                        schedulerUuid,
                        trx,
                    ),
                }
            );
        });
        if (!snapshots) return this.getSchedulerAndTargets(schedulerUuid);
        if (audit && snapshots.before.enabled !== snapshots.after.enabled) {
            logDeliveryChange({
                ...audit,
                action: enabled ? 'enabled' : 'disabled',
                ...snapshots,
            });
        }
        return snapshots.after;
    }

    static readonly OWNER_CHANGED_PAUSE_REASON =
        'The owner changed. The new owner must check the recipients, then turn the delivery on.';

    private static async transferOwnership(
        trx: Knex.Transaction,
        schedulerUuids: string[],
        newOwnerUserUuid: string,
    ): Promise<number> {
        const updatedAt = new Date();
        const paused = await trx(SchedulerTableName)
            .update({
                enabled: false,
                automatically_disabled_reason:
                    SchedulerModel.OWNER_CHANGED_PAUSE_REASON,
                updated_at: updatedAt,
            })
            .whereIn('scheduler_uuid', schedulerUuids)
            .whereNot('created_by', newOwnerUserUuid)
            .where('enabled', true)
            .returning('scheduler_uuid');
        await SchedulerModel.removeQueuedOwnerRuns(
            trx,
            paused.map(({ scheduler_uuid: schedulerUuid }) => schedulerUuid),
        );
        return trx(SchedulerTableName)
            .update({
                created_by: newOwnerUserUuid,
                updated_at: updatedAt,
            })
            .whereIn('scheduler_uuid', schedulerUuids);
    }

    private async lockAuditSchedules(
        trx: Knex.Transaction,
        schedulerUuids: string[],
    ) {
        const ids = await trx(SchedulerTableName)
            .whereIn('scheduler_uuid', schedulerUuids)
            .whereNull('deleted_at')
            .orderBy('scheduler_uuid')
            .forUpdate()
            .pluck<string[]>('scheduler_uuid');
        return Promise.all(
            ids.map((uuid) => this.getSchedulerAndTargets(uuid, trx)),
        );
    }

    private async transferOwnershipAndAudit(
        schedulerUuids: string[],
        newOwnerUserUuid: string,
        audit?: DeliveryChangeActor,
    ): Promise<number> {
        const { before: snapshots, updatedCount: count } =
            await this.database.transaction(async (trx) => {
                const before = audit
                    ? await this.lockAuditSchedules(trx, schedulerUuids)
                    : [];
                const updatedCount = await SchedulerModel.transferOwnership(
                    trx,
                    schedulerUuids,
                    newOwnerUserUuid,
                );
                return { before, updatedCount };
            });
        if (audit) {
            for (const scheduler of snapshots) {
                if (
                    scheduler.createdBy !== newOwnerUserUuid &&
                    scheduler.projectUuid
                ) {
                    logDeliveryChange({
                        ...audit,
                        action: 'reassigned',
                        projectUuid: scheduler.projectUuid,
                        before: scheduler,
                        after: {
                            ...scheduler,
                            createdBy: newOwnerUserUuid,
                            enabled: false,
                        },
                    });
                }
            }
        }
        return count;
    }

    async updateOwner(
        schedulerUuids: string[],
        newOwnerUserUuid: string,
        audit?: DeliveryChangeActor,
    ): Promise<void> {
        await this.transferOwnershipAndAudit(
            schedulerUuids,
            newOwnerUserUuid,
            audit,
        );
    }

    async updateScheduler(
        scheduler: UpdateSchedulerAndTargets,
        audit?: DeliveryChangeContext,
    ): Promise<SchedulerAndTargets> {
        await validateSchedulerWebhookTargets(scheduler.targets);

        const snapshots = await this.database.transaction(async (trx) => {
            const [before] = audit
                ? await this.lockAuditSchedules(trx, [scheduler.schedulerUuid])
                : [];
            await trx(SchedulerTableName)
                .update({
                    name: scheduler.name,
                    message: scheduler.message,
                    format: scheduler.format,
                    cron: scheduler.cron,
                    timezone: scheduler.timezone ?? null,
                    updated_at: new Date(),
                    options: scheduler.options,
                    filters: SchedulerModel.toJsonColumn(scheduler.filters),
                    parameters: SchedulerModel.toJsonColumn(
                        scheduler.parameters,
                    ),
                    parameter_control_values: SchedulerModel.toJsonColumn(
                        getStoredParameterControlValues(
                            scheduler.parameterControlValues,
                        ),
                    ),
                    app_state: SchedulerModel.toJsonColumn(scheduler.appState),
                    custom_viewport_width:
                        scheduler.customViewportWidth ?? null,
                    thresholds: SchedulerModel.toJsonColumn(
                        scheduler.thresholds,
                    ),
                    notification_frequency:
                        scheduler.notificationFrequency || null,
                    selected_tabs:
                        'selectedTabs' in scheduler && scheduler.selectedTabs
                            ? (scheduler.selectedTabs as string[])
                            : null,
                    include_links: scheduler.includeLinks !== false,
                    plain_text_email: scheduler.plainTextEmail === true,
                    use_cached_results: scheduler.useCachedResults === true,
                })
                .where('scheduler_uuid', scheduler.schedulerUuid);

            const slackTargetsToUpdate = scheduler.targets.reduce<string[]>(
                (acc, target) =>
                    isUpdateSchedulerSlackTarget(target)
                        ? [...acc, target.schedulerSlackTargetUuid]
                        : acc,
                [],
            );
            const removedSlack = await trx(SchedulerSlackTargetTableName)
                .delete()
                .where('scheduler_uuid', scheduler.schedulerUuid)
                .andWhere(
                    'scheduler_slack_target_uuid',
                    'not in',
                    slackTargetsToUpdate,
                );

            const msTeamsTargetsToUpdate = scheduler.targets.reduce<string[]>(
                (acc, target) =>
                    isUpdateSchedulerMsTeamsTarget(target)
                        ? [...acc, target.schedulerMsTeamsTargetUuid]
                        : acc,
                [],
            );
            const removedMsTeams = await trx(SchedulerMsTeamsTargetTableName)
                .delete()
                .where('scheduler_uuid', scheduler.schedulerUuid)
                .andWhere(
                    'scheduler_msteams_target_uuid',
                    'not in',
                    msTeamsTargetsToUpdate,
                );

            const googleChatTargetsToUpdate = scheduler.targets.reduce<
                string[]
            >(
                (acc, target) =>
                    isUpdateSchedulerGoogleChatTarget(target)
                        ? [...acc, target.schedulerGoogleChatTargetUuid]
                        : acc,
                [],
            );
            const removedGoogleChat = await trx(
                SchedulerGoogleChatTargetTableName,
            )
                .delete()
                .where('scheduler_uuid', scheduler.schedulerUuid)
                .andWhere(
                    'scheduler_google_chat_target_uuid',
                    'not in',
                    googleChatTargetsToUpdate,
                );

            const emailTargetsToUpdate = scheduler.targets.reduce<string[]>(
                (acc, target) =>
                    isUpdateSchedulerEmailTarget(target)
                        ? [...acc, target.schedulerEmailTargetUuid]
                        : acc,
                [],
            );

            const removedEmail = await trx(SchedulerEmailTargetTableName)
                .delete()
                .where('scheduler_uuid', scheduler.schedulerUuid)
                .andWhere(
                    'scheduler_email_target_uuid',
                    'not in',
                    emailTargetsToUpdate,
                );

            const targetPromises = scheduler.targets.map(async (target) => {
                // Update existing targets
                if (isUpdateSchedulerSlackTarget(target)) {
                    return trx(SchedulerSlackTargetTableName)
                        .update({
                            channel: target.channel,
                            updated_at: new Date(),
                        })
                        .where(
                            'scheduler_slack_target_uuid',
                            target.schedulerSlackTargetUuid,
                        )
                        .andWhere('scheduler_uuid', scheduler.schedulerUuid);
                }
                if (isUpdateSchedulerEmailTarget(target)) {
                    return trx(SchedulerEmailTargetTableName)
                        .update({
                            recipient: target.recipient,
                            updated_at: new Date(),
                        })
                        .where(
                            'scheduler_email_target_uuid',
                            target.schedulerEmailTargetUuid,
                        )
                        .andWhere('scheduler_uuid', scheduler.schedulerUuid);
                }
                // Create new targets
                if (isCreateSchedulerSlackTarget(target)) {
                    return trx(SchedulerSlackTargetTableName).insert({
                        scheduler_uuid: scheduler.schedulerUuid,
                        channel: target.channel,
                        updated_at: new Date(),
                    });
                }
                if (isCreateSchedulerMsTeamsTarget(target)) {
                    return trx(SchedulerMsTeamsTargetTableName).insert({
                        scheduler_uuid: scheduler.schedulerUuid,
                        webhook: target.webhook,
                        updated_at: new Date(),
                    });
                }
                if (isCreateSchedulerGoogleChatTarget(target)) {
                    return trx(SchedulerGoogleChatTargetTableName).insert({
                        scheduler_uuid: scheduler.schedulerUuid,
                        webhook: target.googleChatWebhook,
                        updated_at: new Date(),
                    });
                }

                return trx(SchedulerEmailTargetTableName).insert({
                    scheduler_uuid: scheduler.schedulerUuid,
                    recipient: target.recipient,
                    updated_at: new Date(),
                });
            });

            await Promise.all(targetPromises);
            if (
                scheduler.targets.length === 0 &&
                removedSlack +
                    removedMsTeams +
                    removedGoogleChat +
                    removedEmail >
                    0
            ) {
                await this.pauseDeliveryWithoutTargets(
                    scheduler.schedulerUuid,
                    new Date(),
                    trx,
                );
            }
            return (
                before && {
                    before,
                    after: await this.getSchedulerAndTargets(
                        scheduler.schedulerUuid,
                        trx,
                    ),
                }
            );
        });
        if (!snapshots)
            return this.getSchedulerAndTargets(scheduler.schedulerUuid);
        if (audit)
            logDeliveryChange({ ...audit, action: 'updated', ...snapshots });
        return snapshots.after;
    }

    async deleteScheduler(
        schedulerUuid: string,
        audit?: DeliveryChangeContext,
    ): Promise<void> {
        const before = await this.database.transaction(async (trx) => {
            const [scheduler] = audit
                ? await this.lockAuditSchedules(trx, [schedulerUuid])
                : [];
            await trx(SchedulerTableName)
                .delete()
                .where('scheduler_uuid', schedulerUuid);
            await trx(SchedulerSlackTargetTableName)
                .delete()
                .where('scheduler_uuid', schedulerUuid);
            await trx(SchedulerEmailTargetTableName)
                .delete()
                .where('scheduler_uuid', schedulerUuid);
            return scheduler;
        });
        if (audit && before)
            logDeliveryChange({
                ...audit,
                action: 'deleted',
                before,
                after: null,
            });
    }

    async softDelete(schedulerUuid: string, userUuid: string): Promise<void> {
        await this.database(SchedulerTableName)
            .update({
                deleted_at: new Date(),
                deleted_by_user_uuid: userUuid,
            })
            .where('scheduler_uuid', schedulerUuid)
            .whereNull('deleted_at');
    }

    private async softDeleteByResource(
        column: 'saved_chart_uuid' | 'dashboard_uuid',
        resourceUuid: string,
        userUuid: string,
        audit?: Omit<DeliveryChangeContext, 'actorUserUuid'>,
    ): Promise<SchedulerDb[]> {
        const { before: snapshots, deleted: deletedRows } =
            await this.database.transaction(async (trx) => {
                const schedules = trx(SchedulerTableName)
                    .where(column, resourceUuid)
                    .whereNull('deleted_at');
                const before = audit
                    ? await this.lockAuditSchedules(
                          trx,
                          await schedules
                              .clone()
                              .pluck<string[]>('scheduler_uuid'),
                      )
                    : [];
                const deleted = await schedules
                    .update({
                        deleted_at: new Date(),
                        deleted_by_user_uuid: userUuid,
                    })
                    .returning('*');
                return { before, deleted };
            });
        if (audit) {
            const deletedUuids = new Set(
                deletedRows.map((scheduler) => scheduler.scheduler_uuid),
            );
            for (const scheduler of snapshots) {
                if (deletedUuids.has(scheduler.schedulerUuid)) {
                    logDeliveryChange({
                        ...audit,
                        action: 'deleted',
                        actorUserUuid: userUuid,
                        before: scheduler,
                        after: null,
                    });
                }
            }
        }
        return deletedRows;
    }

    async softDeleteByChartUuid(
        chartUuid: string,
        userUuid: string,
        audit?: Omit<DeliveryChangeContext, 'actorUserUuid'>,
    ): Promise<SchedulerDb[]> {
        return this.softDeleteByResource(
            'saved_chart_uuid',
            chartUuid,
            userUuid,
            audit,
        );
    }

    async softDeleteByDashboardUuid(
        dashboardUuid: string,
        userUuid: string,
        audit?: Omit<DeliveryChangeContext, 'actorUserUuid'>,
    ): Promise<SchedulerDb[]> {
        return this.softDeleteByResource(
            'dashboard_uuid',
            dashboardUuid,
            userUuid,
            audit,
        );
    }

    async restoreByChartUuid(chartUuid: string): Promise<SchedulerDb[]> {
        return this.database(SchedulerTableName)
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('saved_chart_uuid', chartUuid)
            .whereNotNull('deleted_at')
            .returning('*');
    }

    async restoreByDashboardUuid(
        dashboardUuid: string,
    ): Promise<SchedulerDb[]> {
        return this.database(SchedulerTableName)
            .update({
                deleted_at: null,
                deleted_by_user_uuid: null,
            })
            .where('dashboard_uuid', dashboardUuid)
            .whereNotNull('deleted_at')
            .returning('*');
    }

    static parseSchedulerLog(logDb: SchedulerLogDb): SchedulerLog {
        return {
            task: logDb.task as SchedulerLog['task'],
            scheduledTime: logDb.scheduled_time,
            createdAt: logDb.created_at,
            schedulerUuid: logDb.scheduler_uuid,
            jobGroup: logDb.job_group,
            jobId: logDb.job_id,
            status: logDb.status as SchedulerJobStatus,
            target: logDb.target === null ? undefined : logDb.target,
            targetType:
                logDb.target_type === null
                    ? undefined
                    : (logDb.target_type as SchedulerLog['targetType']),
            details: {
                projectUuid: 'missing-project-uuid',
                organizationUuid: 'missing-organization-uuid',
                createdByUserUuid: 'missing-created-by-user-uuid',
                ...(logDb.details || {}),
            },
        };
    }

    async getSchedulerForProject(
        projectUuid: string,
        schedulerUuids?: string[],
    ): Promise<SchedulerAndTargets[]> {
        let schedulerCharts = this.database(SchedulerTableName)
            .select<SelectScheduler[]>(
                `${SchedulerTableName}.*`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
                ),
                `${SavedChartsTableName}.name as saved_chart_name`,
                `${DashboardsTableName}.name as dashboard_name`,
                this.database.raw(`NULL as saved_sql_name`),
                this.database.raw(`NULL as app_name`),
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SavedChartsTableName}.dashboard_uuid`,
                )
                    .andOnNotNull(`${SavedChartsTableName}.dashboard_uuid`)
                    .andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(SpaceTableName, function joinSpaces() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                ).andOnNotNull(`${SavedChartsTableName}.space_id`);
                this.orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                );
            })
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`);
        if (schedulerUuids?.length) {
            schedulerCharts = schedulerCharts.whereIn(
                `${SchedulerTableName}.scheduler_uuid`,
                schedulerUuids,
            );
        }

        let schedulerDashboards = this.database(SchedulerTableName)
            .select<SelectScheduler[]>(
                `${SchedulerTableName}.*`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
                ),
                this.database.raw(`NULL as saved_chart_name`),
                `${DashboardsTableName}.name as dashboard_name`,
                this.database.raw(`NULL as saved_sql_name`),
                this.database.raw(`NULL as app_name`),
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${DashboardsTableName}.space_id`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`);
        if (schedulerUuids?.length) {
            schedulerDashboards = schedulerDashboards.whereIn(
                `${SchedulerTableName}.scheduler_uuid`,
                schedulerUuids,
            );
        }

        let schedulerSqlCharts = this.database(SchedulerTableName)
            .select<SelectScheduler[]>(
                `${SchedulerTableName}.*`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
                ),
                this.database.raw(`NULL as saved_chart_name`),
                this.database.raw(`NULL as dashboard_name`),
                `${SavedSqlTableName}.name as saved_sql_name`,
                this.database.raw(`NULL as app_name`),
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedSqlTableName, function nonDeletedSqlChartJoin() {
                this.on(
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(
                SpaceTableName,
                `${SpaceTableName}.space_uuid`,
                `${SavedSqlTableName}.space_uuid`,
            )
            .leftJoin(
                ProjectTableName,
                `${ProjectTableName}.project_id`,
                `${SpaceTableName}.project_id`,
            )
            .where(`${ProjectTableName}.project_uuid`, projectUuid)
            .whereNull(`${SpaceTableName}.deleted_at`);
        if (schedulerUuids?.length) {
            schedulerSqlCharts = schedulerSqlCharts.whereIn(
                `${SchedulerTableName}.scheduler_uuid`,
                schedulerUuids,
            );
        }

        let schedulerApps = this.database(SchedulerTableName)
            .select<SelectScheduler[]>(
                `${SchedulerTableName}.*`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_name`,
                ),
                this.database.raw(`NULL as saved_chart_name`),
                this.database.raw(`NULL as dashboard_name`),
                this.database.raw(`NULL as saved_sql_name`),
                `${AppsTableName}.name as app_name`,
            )
            .whereNull(`${SchedulerTableName}.deleted_at`)
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(AppsTableName, function nonDeletedAppJoin() {
                this.on(
                    `${AppsTableName}.app_id`,
                    '=',
                    `${SchedulerTableName}.app_uuid`,
                ).andOnNull(`${AppsTableName}.deleted_at`);
            })
            .where(`${AppsTableName}.project_uuid`, projectUuid);
        if (schedulerUuids?.length) {
            schedulerApps = schedulerApps.whereIn(
                `${SchedulerTableName}.scheduler_uuid`,
                schedulerUuids,
            );
        }

        const schedulerDashboardWithTargets =
            await this.getSchedulersWithTargets(await schedulerDashboards);
        const schedulerChartWithTargets = await this.getSchedulersWithTargets(
            await schedulerCharts,
        );
        const schedulerSqlChartWithTargets =
            await this.getSchedulersWithTargets(await schedulerSqlCharts);
        const schedulerAppWithTargets = await this.getSchedulersWithTargets(
            await schedulerApps,
        );

        return [
            ...schedulerChartWithTargets,
            ...schedulerDashboardWithTargets,
            ...schedulerSqlChartWithTargets,
            ...schedulerAppWithTargets,
        ];
    }

    async getSchedulersByUuid(
        projectUuid: string,
        schedulerUuids: string[],
    ): Promise<SchedulerAndTargets[]> {
        if (schedulerUuids.length === 0) {
            return [];
        }
        return this.getSchedulerForProject(projectUuid, schedulerUuids);
    }

    async getSchedulerLogs({
        projectUuid,
        paginateArgs,
        searchQuery,
        filters,
    }: {
        projectUuid: string;
        paginateArgs?: KnexPaginateArgs;
        searchQuery?: string;
        filters?: {
            statuses?: SchedulerJobStatus[];
            createdByUserUuids?: string[];
            destinations?: string[];
        };
    }): Promise<KnexPaginatedData<SchedulerWithLogs>> {
        const schedulers = await this.getSchedulerForProject(projectUuid);

        // Filter schedulers based on filters
        let filteredSchedulers = schedulers;

        // Apply search filter on scheduler name
        if (searchQuery) {
            const searchLower = searchQuery.toLowerCase();
            filteredSchedulers = filteredSchedulers.filter((s) =>
                s.name.toLowerCase().includes(searchLower),
            );
        }

        // Apply createdBy filter
        if (
            filters?.createdByUserUuids &&
            filters.createdByUserUuids.length > 0
        ) {
            filteredSchedulers = filteredSchedulers.filter((s) =>
                filters.createdByUserUuids!.includes(s.createdBy),
            );
        }

        // Apply destinations filter
        if (filters?.destinations && filters.destinations.length > 0) {
            filteredSchedulers = filteredSchedulers.filter((s) =>
                s.targets.some((target) => {
                    if (
                        filters.destinations!.includes('slack') &&
                        isSlackTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('email') &&
                        isEmailTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('msteams') &&
                        isMsTeamsTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('googlechat') &&
                        isGoogleChatTarget(target)
                    ) {
                        return true;
                    }
                    return false;
                }),
            );
        }

        const { schedulerUuids, userUuids, chartUuids, dashboardUuids } =
            filteredSchedulers.reduce<{
                schedulerUuids: string[];
                userUuids: string[];
                chartUuids: string[];
                dashboardUuids: string[];
            }>(
                (acc, s) => ({
                    schedulerUuids: [...acc.schedulerUuids, s.schedulerUuid],
                    userUuids: [...acc.userUuids, s.createdBy],
                    chartUuids: isChartScheduler(s)
                        ? [...acc.chartUuids, s.savedChartUuid]
                        : acc.chartUuids,
                    dashboardUuids: isDashboardScheduler(s)
                        ? [...acc.dashboardUuids, s.dashboardUuid]
                        : acc.dashboardUuids,
                }),
                {
                    schedulerUuids: [],
                    userUuids: [],
                    chartUuids: [],
                    dashboardUuids: [],
                },
            );

        if (schedulerUuids.length === 0) {
            // No schedulers match filters
            return {
                pagination: {
                    page: paginateArgs?.page || 1,
                    pageSize: paginateArgs?.pageSize || 10,
                    totalPageCount: 0,
                    totalResults: 0,
                },
                data: {
                    schedulers: filteredSchedulers,
                    users: [],
                    charts: [],
                    dashboards: [],
                    logs: [],
                },
            };
        }

        const sevenDaysAgo: Date = new Date(
            Date.now() - 7 * 24 * 60 * 60 * 1000,
        );

        let logsQuery = this.database(SchedulerLogTableName)
            .whereIn(`scheduler_uuid`, schedulerUuids)
            .where(`scheduled_time`, '>', sevenDaysAgo)
            .where(`scheduled_time`, '<', new Date());

        // Apply status filter
        if (filters?.statuses && filters.statuses.length > 0) {
            logsQuery = logsQuery.whereIn(`status`, filters.statuses);
        }

        // Dedupe, sort and page in SQL so a page never loads every log row in memory
        const rankedLogsSubquery = logsQuery
            .select(
                '*',
                this.database.raw(
                    'ROW_NUMBER() OVER (PARTITION BY job_id, task, status ORDER BY scheduled_time DESC, created_at DESC) as rn',
                ),
            )
            .as('ranked_logs');

        const uniqueLogsQuery = this.database
            .from(rankedLogsSubquery)
            .where('rn', 1);

        const statusOrderCase = `CASE status ${statusOrder
            .map((_, index) => `WHEN ? THEN ${index}`)
            .join(' ')} ELSE ${statusOrder.length} END`;

        const pagedLogsQuery = uniqueLogsQuery
            .clone()
            .select<SchedulerLogDb[]>(
                'task',
                'scheduler_uuid',
                'status',
                'job_id',
                'job_group',
                'scheduled_time',
                'created_at',
                'target',
                'target_type',
                'details',
            )
            .orderBy('scheduled_time', 'desc')
            .orderByRaw(statusOrderCase, statusOrder)
            .orderBy('created_at', 'desc');

        const { pagination, data: logs } = await KnexPaginate.paginate(
            pagedLogsQuery,
            {
                page: paginateArgs?.page || 1,
                pageSize: paginateArgs?.pageSize || 10,
            },
            uniqueLogsQuery,
        );

        const paginatedLogs: SchedulerLog[] = logs.map(
            SchedulerModel.parseSchedulerLog,
        );

        const users = await this.database(UserTableName)
            .select('first_name', 'last_name', 'user_uuid')
            .whereIn('user_uuid', userUuids);
        const charts = await this.database(SavedChartsTableName)
            .select('name', 'saved_query_uuid')
            .whereIn('saved_query_uuid', chartUuids)
            .whereNull('deleted_at');
        const dashboards = await this.database(DashboardsTableName)
            .select('name', 'dashboard_uuid')
            .whereIn('dashboard_uuid', dashboardUuids)
            .whereNull('deleted_at');

        return {
            pagination,
            data: {
                schedulers: filteredSchedulers,
                users: users.map((u) => ({
                    firstName: u.first_name,
                    lastName: u.last_name,
                    userUuid: u.user_uuid,
                })),
                charts: charts.map((c) => ({
                    name: c.name,
                    savedChartUuid: c.saved_query_uuid,
                })),
                dashboards: dashboards.map((d) => ({
                    name: d.name,
                    dashboardUuid: d.dashboard_uuid,
                })),
                logs: paginatedLogs,
            },
        };
    }

    async logSchedulerJob(log: CreateSchedulerLog): Promise<void> {
        try {
            await this.database(SchedulerLogTableName).insert({
                task: log.task,
                scheduler_uuid: log.schedulerUuid,
                status: log.status,
                job_id: log.jobId,
                job_group: log.jobGroup,
                scheduled_time: log.scheduledTime,
                target: log.target || null,
                target_type: log.targetType || null,
                details: log.details || null,
            });
        } catch (error) {
            const FOREIGN_KEY_VIOLATION_ERROR_CODE = '23503';

            if (!(
                error instanceof DatabaseError &&
                error.code === FOREIGN_KEY_VIOLATION_ERROR_CODE &&
                error.constraint === 'scheduler_log_scheduler_uuid_foreign'
            ))
                throw error;
        }
    }

    async deleteScheduledLogs(schedulerUuid: string): Promise<void> {
        await this.database.transaction(async (trx) => {
            await trx(SchedulerLogTableName)
                .delete()
                .where('scheduler_uuid', schedulerUuid)
                .andWhere('status', SchedulerJobStatus.SCHEDULED);
        });
    }

    static sortLogs = (a: SchedulerLog, b: SchedulerLog) => {
        /**
         *  Sometimes scheduled event is added after the job is completed
            First sort by date DESC, then sort by status,
         */
        if (a.scheduledTime.getTime() === b.scheduledTime.getTime()) {
            return (
                statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status)
            );
        }
        return b.scheduledTime.getTime() - a.scheduledTime.getTime();
    };

    async getGsheetExportStatus(jobId: string, userUuid: string) {
        const jobs = await this.database(SchedulerLogTableName)
            .where(`job_id`, jobId)
            .andWhere('task', 'uploadGsheetFromQuery')
            .orderBy('scheduled_time', 'desc')
            .returning('*');

        const job = jobs.sort(
            (a, b) =>
                statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status),
        )[0];
        if (!job || job.details?.createdByUserUuid !== userUuid)
            throw new NotFoundError('Google Sheets export job not found');

        return job;
    }

    async updateGsheetExportProgress(
        jobId: string,
        progress: GsheetExportProgress,
    ): Promise<void> {
        await this.database(SchedulerLogTableName)
            .where('job_id', jobId)
            .andWhere('task', 'uploadGsheetFromQuery')
            .andWhere('status', SchedulerJobStatus.STARTED)
            .update({
                details: this.database.raw(
                    "coalesce(details, '{}'::jsonb) || ?::jsonb",
                    [JSON.stringify({ progress })],
                ),
            });
    }

    async getJobStatus(jobId: string) {
        const jobs = await this.database(SchedulerLogTableName)
            .where(`job_id`, jobId)
            .orderBy('scheduled_time', 'desc')
            .returning('*');

        if (jobs.length === 0) throw new NotFoundError('Job not found');

        const job = jobs.sort(
            (a, b) =>
                statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status),
        )[0];

        return job;
    }

    async setJobStatus(jobId: string, status: SchedulerJobStatus) {
        await this.database(SchedulerLogTableName)
            .update({ status })
            .where('job_id', jobId);
    }

    async bulkUpdateSchedulersCron(
        schedulerCronUpdates: SchedulerCronUpdate[],
    ) {
        await this.database.transaction(async (trx) => {
            const updatePromises = schedulerCronUpdates.map(
                async ({ schedulerUuid, cron }) => {
                    await trx(SchedulerTableName)
                        .update({ cron })
                        .where('scheduler_uuid', schedulerUuid);
                },
            );

            await Promise.all(updatePromises);
        });
    }

    async getProjectSchedulerRuns({
        projectUuid,
        paginateArgs,
        searchQuery,
        sort,
        filters,
    }: {
        projectUuid: string;
        paginateArgs?: KnexPaginateArgs;
        searchQuery?: string;
        sort?: { column: string; direction: 'asc' | 'desc' };
        filters?: {
            schedulerUuids?: string[];
            statuses?: SchedulerRunStatus[];
            createdByUserUuids?: string[];
            destinations?: string[];
            resourceType?: 'chart' | 'dashboard' | 'sqlChart' | 'app';
            resourceUuids?: string[];
        };
    }): Promise<KnexPaginatedData<SchedulerRun[]>> {
        const schedulers =
            filters?.schedulerUuids && filters.schedulerUuids.length > 0
                ? await this.getSchedulersByUuid(
                      projectUuid,
                      filters.schedulerUuids,
                  )
                : await this.getSchedulerForProject(projectUuid);

        return this.getRunsForSchedulers({
            schedulers,
            paginateArgs,
            searchQuery,
            sort,
            filters,
        });
    }

    async getRunsForSchedulers({
        schedulers,
        paginateArgs,
        searchQuery,
        sort,
        filters,
        latestOnly,
    }: {
        schedulers: SchedulerAndTargets[];
        paginateArgs?: KnexPaginateArgs;
        searchQuery?: string;
        sort?: { column: string; direction: 'asc' | 'desc' };
        filters?: {
            schedulerUuids?: string[];
            statuses?: SchedulerRunStatus[];
            createdByUserUuids?: string[];
            destinations?: string[];
            resourceType?: 'chart' | 'dashboard' | 'sqlChart' | 'app';
            resourceUuids?: string[];
        };
        // When true, returns at most one row per scheduler (its most recent run)
        // by adding a per-scheduler ROW_NUMBER filter at the SQL layer.
        latestOnly?: boolean;
    }): Promise<KnexPaginatedData<SchedulerRun[]>> {
        // Apply scheduler-level filters
        let filteredSchedulers = schedulers;

        if (searchQuery) {
            const searchLower = searchQuery.toLowerCase();
            filteredSchedulers = filteredSchedulers.filter((s) =>
                s.name.toLowerCase().includes(searchLower),
            );
        }

        if (filters?.schedulerUuids && filters.schedulerUuids.length > 0) {
            const schedulerUuidSet = new Set(filters.schedulerUuids);
            filteredSchedulers = filteredSchedulers.filter((s) =>
                schedulerUuidSet.has(s.schedulerUuid),
            );
        }

        if (
            filters?.createdByUserUuids &&
            filters.createdByUserUuids.length > 0
        ) {
            filteredSchedulers = filteredSchedulers.filter((s) =>
                filters.createdByUserUuids!.includes(s.createdBy),
            );
        }

        if (filters?.destinations && filters.destinations.length > 0) {
            filteredSchedulers = filteredSchedulers.filter((s) =>
                s.targets.some((target) => {
                    if (
                        filters.destinations!.includes('slack') &&
                        isSlackTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('email') &&
                        isEmailTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('msteams') &&
                        isMsTeamsTarget(target)
                    ) {
                        return true;
                    }
                    if (
                        filters.destinations!.includes('googlechat') &&
                        isGoogleChatTarget(target)
                    ) {
                        return true;
                    }
                    return false;
                }),
            );
        }

        if (filters?.resourceType) {
            filteredSchedulers = filteredSchedulers.filter((s) => {
                switch (filters.resourceType) {
                    case 'chart':
                        return isChartScheduler(s);
                    case 'sqlChart':
                        return isSqlChartScheduler(s);
                    case 'dashboard':
                        return isDashboardScheduler(s);
                    default:
                        return true;
                }
            });
        }

        if (filters?.resourceUuids && filters.resourceUuids.length > 0) {
            filteredSchedulers = filteredSchedulers.filter((s) => {
                const resourceUuid =
                    s.savedChartUuid ?? s.savedSqlUuid ?? s.dashboardUuid;
                return (
                    resourceUuid !== null &&
                    filters.resourceUuids!.includes(resourceUuid)
                );
            });
        }

        if (filteredSchedulers.length === 0) {
            return {
                pagination: {
                    page: paginateArgs?.page || 1,
                    pageSize: paginateArgs?.pageSize || 10,
                    totalPageCount: 0,
                    totalResults: 0,
                },
                data: [],
            };
        }

        const schedulerUuids = filteredSchedulers.map((s) => s.schedulerUuid);

        // Query parent jobs (where job_id = job_group) with aggregated child counts
        const sevenDaysAgo: Date = new Date(
            Date.now() - 7 * 24 * 60 * 60 * 1000,
        );
        const now = new Date();

        const relevantParentRunsQuery = this.database(SchedulerLogTableName)
            .whereRaw('job_id = job_group')
            .whereIn('scheduler_uuid', schedulerUuids)
            .where('scheduled_time', '>', sevenDaysAgo)
            .where('scheduled_time', '<', now);
        const relevantParentJobIdsSubquery = relevantParentRunsQuery
            .clone()
            .distinct('job_id');

        // Build subquery for child job counts - only count most recent status per child
        // First, get the most recent entry for each child job
        const rankedChildJobsSubquery = this.database(SchedulerLogTableName)
            .select(
                'job_id',
                'job_group',
                'status',
                'details',
                this.database.raw(
                    'ROW_NUMBER() OVER (PARTITION BY job_id ORDER BY created_at DESC) as rn',
                ),
            )
            .whereRaw('job_id != job_group') // Only child jobs
            .whereIn('job_group', relevantParentJobIdsSubquery)
            .as('ranked_children');

        // Then count only the most recent status of each child (rn = 1)
        const childCountsSubquery = this.database
            .from(rankedChildJobsSubquery)
            .select(
                'job_group',
                this.database.raw('COUNT(*) as total'),
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.SCHEDULED}' THEN 1 END) as scheduled_count`,
                ),
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.STARTED}' THEN 1 END) as started_count`,
                ),
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.COMPLETED}' THEN 1 END) as completed_count`,
                ),
                // A Google Sheets run that a newer run superseded is not a
                // failure: the newer run writes the tab.
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.ERROR}' AND COALESCE((details::jsonb->>'superseded')::boolean, false) = false THEN 1 END) as error_count`,
                ),
                // Count batch jobs with partial delivery failures (some succeeded, some failed)
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.COMPLETED}' AND (
                        (details::jsonb->>'partialFailure')::boolean = true
                        OR (
                            COALESCE((details::jsonb->'batchResult'->>'failed')::int, 0) > 0
                            AND COALESCE((details::jsonb->'batchResult'->>'succeeded')::int, 0) > 0
                        )
                    ) THEN 1 END) as batch_partial_failure_count`,
                ),
                // Count batch jobs with total delivery failures (none succeeded, all failed)
                this.database.raw(
                    `COUNT(CASE WHEN status = '${SchedulerJobStatus.COMPLETED}' AND (
                        COALESCE((details::jsonb->'batchResult'->>'failed')::int, 0) > 0
                        AND COALESCE((details::jsonb->'batchResult'->>'succeeded')::int, 0) = 0
                    ) THEN 1 END) as batch_total_failure_count`,
                ),
            )
            .where('rn', 1)
            .groupBy('job_group')
            .as('child_counts');

        // Use window function (ROW_NUMBER) to get only the most recent parent job per run
        // This approach is safer and more compatible than DISTINCT ON
        const rankedRunsSubquery = relevantParentRunsQuery
            .clone()
            .select(
                'job_id',
                'scheduler_uuid',
                'scheduled_time',
                'status',
                'created_at',
                'details',
                this.database.raw(
                    'ROW_NUMBER() OVER (PARTITION BY job_id ORDER BY created_at DESC) as rn',
                ),
            )
            .as('ranked_runs');

        const distinctRunsSubquery = this.database
            .from(rankedRunsSubquery)
            .where('rn', 1)
            .as('distinct_runs');

        const runsQuery = this.database(distinctRunsSubquery)
            .select(
                'distinct_runs.job_id as run_id',
                'distinct_runs.scheduler_uuid',
                'distinct_runs.scheduled_time',
                'distinct_runs.status',
                'distinct_runs.created_at',
                'distinct_runs.details',
                `${SchedulerTableName}.name as scheduler_name`,
                `${SchedulerTableName}.format`,
                this.database.raw(
                    `CASE WHEN ${SchedulerTableName}.saved_chart_uuid IS NOT NULL THEN '${SchedulerResourceType.CHART}' WHEN ${SchedulerTableName}.saved_sql_uuid IS NOT NULL THEN '${SchedulerResourceType.SQL_CHART}' WHEN ${SchedulerTableName}.app_uuid IS NOT NULL THEN '${SchedulerResourceType.APP}' ELSE '${SchedulerResourceType.DASHBOARD}' END as resource_type`,
                ),
                this.database.raw(
                    `COALESCE(${SchedulerTableName}.saved_chart_uuid, ${SchedulerTableName}.saved_sql_uuid, ${SchedulerTableName}.app_uuid, ${SchedulerTableName}.dashboard_uuid) as resource_uuid`,
                ),
                this.database.raw(
                    `COALESCE(${SavedChartsTableName}.name, ${SavedSqlTableName}.name, ${DashboardsTableName}.name, ${AppsTableName}.name) as resource_name`,
                ),
                `${SchedulerTableName}.created_by as created_by_user_uuid`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_user_name`,
                ),
                this.database.raw('COALESCE(child_counts.total, 0) as total'),
                this.database.raw(
                    'COALESCE(child_counts.scheduled_count, 0) as scheduled_count',
                ),
                this.database.raw(
                    'COALESCE(child_counts.started_count, 0) as started_count',
                ),
                this.database.raw(
                    'COALESCE(child_counts.completed_count, 0) as completed_count',
                ),
                this.database.raw(
                    'COALESCE(child_counts.error_count, 0) as error_count',
                ),
                // Compute run_status in SQL so it can be used in outer query for filtering/sorting
                // (SELECT aliases can't be referenced in WHERE, so we wrap this as a subquery)
                this.database.raw(`
                    CASE
                        -- Parent failed
                        WHEN distinct_runs.status = '${SchedulerJobStatus.ERROR}' THEN '${SchedulerRunStatus.FAILED}'

                        -- Parent not started
                        WHEN distinct_runs.status = '${SchedulerJobStatus.SCHEDULED}' THEN '${SchedulerRunStatus.SCHEDULED}'

                        -- Parent completed with child job errors
                        WHEN distinct_runs.status = '${SchedulerJobStatus.COMPLETED}'
                             AND COALESCE(child_counts.error_count, 0) > 0 THEN '${SchedulerRunStatus.PARTIAL_FAILURE}'

                        -- Parent completed with batch delivery total failures (all targets failed)
                        WHEN distinct_runs.status = '${SchedulerJobStatus.COMPLETED}'
                             AND COALESCE(child_counts.batch_total_failure_count, 0) > 0 THEN '${SchedulerRunStatus.FAILED}'

                        -- Parent completed with partial failures (e.g., some charts failed in dashboard export)
                        WHEN distinct_runs.status = '${SchedulerJobStatus.COMPLETED}'
                             AND distinct_runs.details IS NOT NULL
                             AND jsonb_array_length(COALESCE(distinct_runs.details::jsonb->'partialFailures', '[]'::jsonb)) > 0 THEN '${SchedulerRunStatus.PARTIAL_FAILURE}'

                        -- Parent completed with batch delivery partial failures (e.g., some email targets failed)
                        WHEN distinct_runs.status = '${SchedulerJobStatus.COMPLETED}'
                             AND COALESCE(child_counts.batch_partial_failure_count, 0) > 0 THEN '${SchedulerRunStatus.PARTIAL_FAILURE}'

                        -- Parent completed, no errors
                        WHEN distinct_runs.status = '${SchedulerJobStatus.COMPLETED}' THEN '${SchedulerRunStatus.COMPLETED}'

                        -- Parent or children still running
                        WHEN distinct_runs.status = '${SchedulerJobStatus.STARTED}'
                             OR COALESCE(child_counts.started_count, 0) > 0
                             OR COALESCE(child_counts.scheduled_count, 0) > 0 THEN '${SchedulerRunStatus.RUNNING}'

                        ELSE '${SchedulerRunStatus.SCHEDULED}'
                    END as run_status
                `),
            )
            .leftJoin(
                childCountsSubquery,
                'distinct_runs.job_id',
                'child_counts.job_group',
            )
            .leftJoin(
                SchedulerTableName,
                `${SchedulerTableName}.scheduler_uuid`,
                'distinct_runs.scheduler_uuid',
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(SavedSqlTableName, function nonDeletedSqlChartJoin() {
                this.on(
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(AppsTableName, function nonDeletedAppJoin() {
                this.on(
                    `${AppsTableName}.app_id`,
                    '=',
                    `${SchedulerTableName}.app_uuid`,
                ).andOnNull(`${AppsTableName}.deleted_at`);
            });

        // Wrap runsQuery as a subquery so we can filter/sort on computed columns like run_status
        // (WHERE clause can't reference SELECT aliases, so we need an outer query)
        const runsWithStatusSubquery = runsQuery.as('runs_with_status');

        let finalQuery;
        if (latestOnly) {
            // Add a per-scheduler ROW_NUMBER and keep only rn = 1 so we get the
            // most recent run for each scheduler (avoids pulling N runs/scheduler
            // just to take the first one in JS).
            const rankedPerSchedulerSubquery = this.database(
                runsWithStatusSubquery,
            )
                .select(
                    '*',
                    this.database.raw(
                        'ROW_NUMBER() OVER (PARTITION BY scheduler_uuid ORDER BY scheduled_time DESC) as scheduler_rn',
                    ),
                )
                .as('ranked_per_scheduler');
            finalQuery = this.database(rankedPerSchedulerSubquery)
                .select('*')
                .where('scheduler_rn', 1);
        } else {
            finalQuery = this.database(runsWithStatusSubquery).select('*');
        }

        // Apply runStatus filter on the outer query (run_status is now a real column)
        if (filters?.statuses && filters.statuses.length > 0) {
            finalQuery = finalQuery.whereIn('run_status', filters.statuses);
        }

        // Apply sorting on the outer query
        if (sort && sort.column && sort.direction) {
            let sortColumn: string = sort.column;
            // Map the sort column to the actual column name
            if (sort.column === 'scheduledTime') {
                sortColumn = 'scheduled_time';
            } else if (sort.column === 'createdAt') {
                sortColumn = 'created_at';
            } else if (sort.column === 'runStatus') {
                sortColumn = 'run_status';
            }
            finalQuery = finalQuery.orderBy(sortColumn, sort.direction);
        } else {
            finalQuery = finalQuery.orderBy('scheduled_time', 'desc');
        }

        // Paginate the final, filtered query
        const { pagination, data } = await KnexPaginate.paginate(
            finalQuery,
            paginateArgs,
        );

        // Map database results to SchedulerRun type
        // run_status is now computed in SQL, so we just read it from the row
        interface SchedulerRunRow {
            run_id: string;
            scheduler_uuid: string;
            scheduler_name: string;
            format: SchedulerFormat;
            scheduled_time: Date;
            status: SchedulerJobStatus;
            run_status: SchedulerRunStatus; // Computed in SQL
            created_at: Date;
            details: Record<string, AnyType> | null;
            total: string;
            scheduled_count: string;
            started_count: string;
            completed_count: string;
            error_count: string;
            resource_type: SchedulerResourceType;
            resource_uuid: string;
            resource_name: string;
            created_by_user_uuid: string;
            created_by_user_name: string;
        }

        const runs: SchedulerRun[] = (data as unknown as SchedulerRunRow[]).map(
            (row) => {
                const logCounts: LogCounts = {
                    total: parseInt(row.total, 10),
                    scheduled: parseInt(row.scheduled_count, 10),
                    started: parseInt(row.started_count, 10),
                    completed: parseInt(row.completed_count, 10),
                    error: parseInt(row.error_count, 10),
                };

                return {
                    runId: row.run_id,
                    schedulerUuid: row.scheduler_uuid,
                    schedulerName: row.scheduler_name,
                    scheduledTime: row.scheduled_time,
                    status: row.status as SchedulerJobStatus,
                    runStatus: row.run_status as SchedulerRunStatus, // Use DB-computed value
                    createdAt: row.created_at,
                    details: row.details,
                    logCounts,
                    resourceType: row.resource_type,
                    resourceUuid: row.resource_uuid,
                    resourceName: row.resource_name,
                    createdByUserUuid: row.created_by_user_uuid,
                    createdByUserName: row.created_by_user_name,
                    format: row.format as SchedulerFormat,
                };
            },
        );

        return {
            pagination,
            data: runs,
        };
    }

    async attachLatestRunToSchedulerList(
        schedulers: SchedulerAndTargets[],
    ): Promise<SchedulerAndTargets[]> {
        if (schedulers.length === 0) {
            return schedulers;
        }

        const runs = await this.getRunsForSchedulers({
            schedulers,
            latestOnly: true,
        });

        const latestRunByScheduler = new Map<string, SchedulerRun>();
        runs.data.forEach((run) => {
            latestRunByScheduler.set(run.schedulerUuid, run);
        });

        return schedulers.map((scheduler) => ({
            ...scheduler,
            latestRun:
                latestRunByScheduler.get(scheduler.schedulerUuid) ?? null,
        }));
    }

    async attachLatestRunToSchedulers(
        schedulers: KnexPaginatedData<SchedulerAndTargets[]>,
    ): Promise<KnexPaginatedData<SchedulerAndTargets[]>> {
        return {
            ...schedulers,
            data: await this.attachLatestRunToSchedulerList(schedulers.data),
        };
    }

    async getRunLogs(runId: string): Promise<SchedulerRunLogsResponse> {
        // Get ALL parent job entries (there may be multiple status updates)
        const parentJobs = await this.database(SchedulerLogTableName)
            .select(
                `${SchedulerLogTableName}.*`,
                `${SchedulerTableName}.name as scheduler_name`,
                this.database.raw(
                    `CASE WHEN ${SchedulerTableName}.saved_chart_uuid IS NOT NULL THEN '${SchedulerResourceType.CHART}' WHEN ${SchedulerTableName}.saved_sql_uuid IS NOT NULL THEN '${SchedulerResourceType.SQL_CHART}' WHEN ${SchedulerTableName}.app_uuid IS NOT NULL THEN '${SchedulerResourceType.APP}' ELSE '${SchedulerResourceType.DASHBOARD}' END as resource_type`,
                ),
                this.database.raw(
                    `COALESCE(${SchedulerTableName}.saved_chart_uuid, ${SchedulerTableName}.saved_sql_uuid, ${SchedulerTableName}.app_uuid, ${SchedulerTableName}.dashboard_uuid) as resource_uuid`,
                ),
                this.database.raw(
                    `COALESCE(${SavedChartsTableName}.name, ${SavedSqlTableName}.name, ${DashboardsTableName}.name, ${AppsTableName}.name) as resource_name`,
                ),
                `${SchedulerTableName}.created_by as created_by_user_uuid`,
                this.database.raw(
                    `(${UserTableName}.first_name || ' ' || ${UserTableName}.last_name) as created_by_user_name`,
                ),
            )
            .leftJoin(
                SchedulerTableName,
                `${SchedulerTableName}.scheduler_uuid`,
                `${SchedulerLogTableName}.scheduler_uuid`,
            )
            .leftJoin(
                UserTableName,
                `${UserTableName}.user_uuid`,
                `${SchedulerTableName}.created_by`,
            )
            .leftJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .leftJoin(SavedSqlTableName, function nonDeletedSqlChartJoin() {
                this.on(
                    `${SavedSqlTableName}.saved_sql_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_sql_uuid`,
                ).andOnNull(`${SavedSqlTableName}.deleted_at`);
            })
            .leftJoin(AppsTableName, function nonDeletedAppJoin() {
                this.on(
                    `${AppsTableName}.app_id`,
                    '=',
                    `${SchedulerTableName}.app_uuid`,
                ).andOnNull(`${AppsTableName}.deleted_at`);
            })
            .where(`${SchedulerLogTableName}.job_id`, runId)
            .whereRaw(
                `${SchedulerLogTableName}.job_id = ${SchedulerLogTableName}.job_group`,
            )
            .whereNot(`${SchedulerLogTableName}.scheduler_uuid`, null)
            .orderBy(`${SchedulerLogTableName}.created_at`, 'asc');

        if (!parentJobs || parentJobs.length === 0) {
            throw new NotFoundError(`Run with ID ${runId} not found`);
        }

        // Get child jobs
        const childJobs = await this.database(SchedulerLogTableName)
            .select()
            .where('job_group', runId)
            .whereNot('job_id', runId)
            .orderBy('created_at', 'asc');

        // Map parent jobs to SchedulerRunLog type
        // job_group is guaranteed to be present due to WHERE clause filtering
        const parentLogs: SchedulerRunLog[] = parentJobs.map((job) => ({
            jobId: job.job_id,
            jobGroup: job.job_group as string,
            task: job.task as SchedulerTaskName,
            status: job.status as SchedulerJobStatus,
            scheduledTime: job.scheduled_time,
            createdAt: job.created_at,
            target: job.target || null,
            targetType:
                (job.target_type as
                    | 'email'
                    | 'slack'
                    | 'msteams'
                    | 'gsheets') || null,
            details: job.details || null,
            isParent: true,
        }));

        const childLogs: SchedulerRunLog[] = childJobs.map((job) => ({
            jobId: job.job_id,
            jobGroup: job.job_group as string,
            task: job.task as SchedulerTaskName,
            status: job.status as SchedulerJobStatus,
            scheduledTime: job.scheduled_time,
            createdAt: job.created_at,
            target: job.target || null,
            targetType:
                (job.target_type as
                    | 'email'
                    | 'slack'
                    | 'msteams'
                    | 'gsheets') || null,
            details: job.details || null,
            isParent: false,
        }));

        // Merge and sort all logs by created_at
        const allLogs = [...parentLogs, ...childLogs].sort(
            (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
        );

        // Use first parent job for metadata
        const firstParentJob = parentJobs[0];

        return {
            runId,
            schedulerUuid: firstParentJob.scheduler_uuid,
            schedulerName: firstParentJob.scheduler_name,
            scheduledTime: firstParentJob.scheduled_time,
            logs: allLogs,
            resourceType: firstParentJob.resource_type,
            resourceUuid: firstParentJob.resource_uuid,
            resourceName: firstParentJob.resource_name,
            createdByUserUuid: firstParentJob.created_by_user_uuid,
            createdByUserName: firstParentJob.created_by_user_name,
        };
    }

    /**
     * Get a summary of schedulers owned by a user across all projects.
     * Returns the total count and breakdown by project.
     */
    async getSchedulersSummaryByOwner(
        organizationUuid: string,
        userUuid: string,
    ): Promise<UserSchedulersSummary> {
        type ProjectCountRow = {
            project_uuid: string;
            project_name: string;
            count: string | number;
            has_gsheets: boolean;
        };

        const results = await Promise.all(
            this.ownedSchedulerQueriesInOrganization(
                organizationUuid,
                userUuid,
            ).map((query) =>
                query
                    .count('* as count')
                    .select<ProjectCountRow[]>(
                        `${ProjectTableName}.project_uuid`,
                        `${ProjectTableName}.name as project_name`,
                        this.database.raw('bool_or(?? = ?) as has_gsheets', [
                            `${SchedulerTableName}.format`,
                            SchedulerFormat.GSHEETS,
                        ]),
                    )
                    .groupBy(
                        `${ProjectTableName}.project_uuid`,
                        `${ProjectTableName}.name`,
                    ),
            ),
        );

        // Merge results by project
        const projectMap = new Map<
            string,
            { projectUuid: string; projectName: string; count: number }
        >();

        const allResults = results.flat();

        allResults.forEach((row) => {
            const existing = projectMap.get(row.project_uuid);
            const rowCount = Number(row.count);
            if (existing) {
                existing.count += rowCount;
            } else {
                projectMap.set(row.project_uuid, {
                    projectUuid: row.project_uuid,
                    projectName: row.project_name,
                    count: rowCount,
                });
            }
        });

        const byProject = Array.from(projectMap.values());
        const totalCount = byProject.reduce((sum, p) => sum + p.count, 0);

        return {
            totalCount,
            hasGsheetsSchedulers: allResults.some((row) => row.has_gsheets),
            byProject,
        };
    }

    /**
     * Update ownership of all schedulers from one user to another in specific projects.
     * Returns the number of schedulers updated.
     */
    async updateOwnerByUser(
        organizationUuid: string,
        fromUserUuid: string,
        toUserUuid: string,
        projectUuids: string[],
        actorUserUuid?: string | null,
    ): Promise<number> {
        const schedulerRows = await Promise.all(
            this.ownedSchedulerQueriesInOrganization(
                organizationUuid,
                fromUserUuid,
            ).map((query) =>
                query
                    .whereIn(`${ProjectTableName}.project_uuid`, projectUuids)
                    .select<{ scheduler_uuid: string }[]>(
                        `${SchedulerTableName}.scheduler_uuid`,
                    ),
            ),
        );
        const allSchedulerUuids = schedulerRows
            .flat()
            .map((row) => row.scheduler_uuid);

        if (allSchedulerUuids.length === 0) {
            return 0;
        }

        return this.transferOwnershipAndAudit(
            allSchedulerUuids,
            toUserUuid,
            actorUserUuid === undefined
                ? undefined
                : { actorUserUuid, organizationUuid },
        );
    }

    private ownedSchedulerQueriesInOrganization(
        organizationUuid: string,
        userUuid: string,
    ) {
        const chartSchedulers = this.database(SchedulerTableName);
        chartSchedulers
            .innerJoin(SavedChartsTableName, function nonDeletedChartJoin() {
                this.on(
                    `${SavedChartsTableName}.saved_query_uuid`,
                    '=',
                    `${SchedulerTableName}.saved_chart_uuid`,
                ).andOnNull(`${SavedChartsTableName}.deleted_at`);
            })
            .leftJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SavedChartsTableName}.dashboard_uuid`,
                )
                    .andOnNotNull(`${SavedChartsTableName}.dashboard_uuid`)
                    .andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .innerJoin(SpaceTableName, function joinSpaces() {
                this.on(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${SavedChartsTableName}.space_id`,
                ).andOnNotNull(`${SavedChartsTableName}.space_id`);
                this.orOn(
                    `${SpaceTableName}.space_id`,
                    '=',
                    `${DashboardsTableName}.space_id`,
                );
            })
            .whereNotNull(`${SchedulerTableName}.saved_chart_uuid`);

        const dashboardSchedulers = this.database(SchedulerTableName);
        dashboardSchedulers
            .innerJoin(DashboardsTableName, function nonDeletedDashboardJoin() {
                this.on(
                    `${DashboardsTableName}.dashboard_uuid`,
                    '=',
                    `${SchedulerTableName}.dashboard_uuid`,
                ).andOnNull(`${DashboardsTableName}.deleted_at`);
            })
            .innerJoin(
                SpaceTableName,
                `${SpaceTableName}.space_id`,
                `${DashboardsTableName}.space_id`,
            )
            .whereNotNull(`${SchedulerTableName}.dashboard_uuid`);

        return [chartSchedulers, dashboardSchedulers].map((query) =>
            query
                .innerJoin(
                    ProjectTableName,
                    `${ProjectTableName}.project_id`,
                    `${SpaceTableName}.project_id`,
                )
                .innerJoin(
                    OrganizationTableName,
                    `${OrganizationTableName}.organization_id`,
                    `${ProjectTableName}.organization_id`,
                )
                .where(
                    `${OrganizationTableName}.organization_uuid`,
                    organizationUuid,
                )
                .where(`${SchedulerTableName}.created_by`, userUuid)
                .whereNull(`${SchedulerTableName}.deleted_at`)
                .whereNull(`${SpaceTableName}.deleted_at`),
        );
    }
}
