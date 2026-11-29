import {
    assertUnreachable,
    generateSlug,
    MAX_CONTENT_SLUG_LENGTH,
    truncateSlug,
} from '@lightdash/common';
import { Knex } from 'knex';
import { validate as isValidUuid } from 'uuid';
import { AppsTableName } from '../database/entities/apps';
import { AppSlugMappingsTableName } from '../database/entities/appSlugMappings';
import { ComposerChartsTableName } from '../database/entities/composerCharts';
import { DashboardsTableName } from '../database/entities/dashboards';
import { DashboardSlugMappingsTableName } from '../database/entities/dashboardSlugMappings';
import { DocumentsTableName } from '../database/entities/documents';
import { ProjectTableName } from '../database/entities/projects';
import { SavedChartsTableName } from '../database/entities/savedCharts';
import { SavedChartSlugMappingsTableName } from '../database/entities/savedChartSlugMappings';
import { SavedSqlTableName } from '../database/entities/savedSql';
import { SpaceTableName } from '../database/entities/spaces';

type ProjectUuidSlugTable =
    | typeof DocumentsTableName
    | typeof AppsTableName
    | typeof SavedChartsTableName
    | typeof SavedSqlTableName
    | typeof DashboardsTableName
    | typeof ComposerChartsTableName;

type SlugTable = ProjectUuidSlugTable | typeof SpaceTableName;

const PROJECT_SLUG_LOCK_NAMESPACE = 2;
const SPACE_ACCESS_LOCK_NAMESPACE = 3;
const ORGANIZATION_PROJECT_SLUG_LOCK_NAMESPACE = 5;

const MAX_GENERATED_APP_SLUG_LENGTH = 255;

// The slug alias tables store varchar(255). A longer previous slug was never
// usable as a content-as-code file name, so renames do not keep it as an alias.
export const MAX_SLUG_ALIAS_LENGTH = 255;
const MAX_GENERATED_PROJECT_SLUG_LENGTH = 255;

const getSlugCandidate = (
    tableName: SlugTable,
    baseSlug: string,
    increment: number,
): string => {
    const suffix = increment === 0 ? '' : `-${increment}`;
    switch (tableName) {
        case AppsTableName:
            return `${baseSlug.slice(
                0,
                MAX_GENERATED_APP_SLUG_LENGTH - suffix.length,
            )}${suffix}`;
        case SavedChartsTableName:
        case DashboardsTableName:
        case DocumentsTableName:
        case SavedSqlTableName:
        case ComposerChartsTableName:
        case SpaceTableName:
            return `${truncateSlug(
                baseSlug,
                MAX_CONTENT_SLUG_LENGTH - suffix.length,
            )}${suffix}`;
        default:
            return assertUnreachable(tableName, 'getSlugCandidate');
    }
};

/**
 * Serialize the small find-then-insert window for a project slug. Database
 * constraints remain the final authority for project-scoped uniqueness.
 */
export const acquireProjectSlugLock = async (
    trx: Knex,
    projectUuid: string,
    slug: string,
): Promise<void> => {
    await trx.raw('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
        PROJECT_SLUG_LOCK_NAMESPACE,
        `${projectUuid}:${slug}`,
    ]);
};

export const acquireSpaceAccessLock = async (
    trx: Knex,
    spaceUuid: string,
): Promise<void> => {
    await trx.raw('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
        SPACE_ACCESS_LOCK_NAMESPACE,
        spaceUuid,
    ]);
};

export const generateUniqueProjectSlug = async (
    trx: Knex,
    organizationId: number,
    name: string,
): Promise<string> => {
    const generatedSlug = generateSlug(name).slice(
        0,
        MAX_GENERATED_PROJECT_SLUG_LENGTH,
    );
    const baseSlug = generatedSlug || 'project';

    let increment = 0;
    for (;;) {
        const suffix = increment === 0 ? '' : `-${increment}`;
        const candidate = `${baseSlug.slice(
            0,
            MAX_GENERATED_PROJECT_SLUG_LENGTH - suffix.length,
        )}${suffix}`;
        // eslint-disable-next-line no-await-in-loop
        await trx.raw('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
            ORGANIZATION_PROJECT_SLUG_LOCK_NAMESPACE,
            `${organizationId}:${candidate}`,
        ]);
        // eslint-disable-next-line no-await-in-loop
        const existing = await trx(ProjectTableName)
            .select('slug')
            .where({ organization_id: organizationId, slug: candidate })
            .first();
        if (!existing) return candidate;
        increment += 1;
    }
};

export function generateUniqueSlugScopedToProject(
    trx: Knex,
    projectUuid: string,
    tableName: ProjectUuidSlugTable,
    name: string,
): Promise<string>;
export function generateUniqueSlugScopedToProject(
    trx: Knex,
    projectId: number,
    tableName: typeof SpaceTableName,
    name: string,
): Promise<string>;
export async function generateUniqueSlugScopedToProject(
    trx: Knex,
    projectOwner: string | number,
    tableName: SlugTable,
    name: string,
): Promise<string> {
    const baseSlug = generateSlug(name);
    let increment = 0;
    for (;;) {
        const candidate = getSlugCandidate(tableName, baseSlug, increment);
        if (
            tableName === SavedChartsTableName ||
            tableName === DocumentsTableName ||
            tableName === DashboardsTableName ||
            tableName === AppsTableName ||
            tableName === ComposerChartsTableName
        ) {
            // Alias and canonical rows cannot share a database constraint, so
            // all content writers lock the exact candidate before checking both.
            // eslint-disable-next-line no-await-in-loop
            await acquireProjectSlugLock(
                trx,
                projectOwner as string,
                candidate,
            );
        }
        const ownerColumn =
            tableName === SpaceTableName
                ? `${SpaceTableName}.project_id`
                : `${tableName}.project_uuid`;
        // Slug reservations include soft-deleted rows so restoring content
        // cannot create an ambiguous project-scoped identity.
        // eslint-disable-next-line no-await-in-loop
        const existing = await trx(tableName)
            .select(`${tableName}.slug`)
            .where(ownerColumn, projectOwner)
            .where(`${tableName}.slug`, candidate)
            .first();
        let isReserved = existing !== undefined;

        if (
            !isReserved &&
            (tableName === SavedChartsTableName ||
                tableName === DashboardsTableName ||
                tableName === AppsTableName)
        ) {
            const mappingsTable =
                // eslint-disable-next-line no-nested-ternary
                tableName === SavedChartsTableName
                    ? SavedChartSlugMappingsTableName
                    : tableName === DashboardsTableName
                      ? DashboardSlugMappingsTableName
                      : AppSlugMappingsTableName;
            // eslint-disable-next-line no-await-in-loop
            const historical = await trx(mappingsTable)
                .select(`${mappingsTable}.slug`)
                .where(`${mappingsTable}.project_uuid`, projectOwner)
                .where(`${mappingsTable}.slug`, candidate)
                .first();
            isReserved = historical !== undefined;
        }

        // Page links resolve a uuid-shaped id as a uuid first, so a slug must not be another chart's uuid
        if (
            !isReserved &&
            tableName === ComposerChartsTableName &&
            isValidUuid(candidate)
        ) {
            // eslint-disable-next-line no-await-in-loop
            const chartWithUuid = await trx(ComposerChartsTableName)
                .select('composer_chart_uuid')
                .where('composer_chart_uuid', candidate)
                .first();
            isReserved = chartWithUuid !== undefined;
        }

        if (!isReserved) return candidate;
        increment += 1;
    }
}
