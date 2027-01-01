import type { Knex } from 'knex';
import type { AuditLogEvent } from './auditLog';

/**
 * Returns the UUID of the organization that owns a project, or undefined
 * when the project does not exist.
 */
export type ProjectOrganizationLookup = (
    projectUuid: string,
) => Promise<string | undefined>;

/**
 * Ownership fields that the audit logger derives itself, so they do not
 * depend on the organization the caller put on the resource.
 */
export type AuditOrganizationRelation = 'same' | 'different' | 'unknown';

export type AuditOwnership = {
    /** Organization that owns `resource.projectUuid`, read from the database. */
    projectOrganizationUuid?: string;
    /** The actor's organization differs from the resource's organization. */
    crossOrganization?: boolean;
    /** The caller's `resource.organizationUuid` differs from the project's owner. */
    resourceOrganizationMismatch?: boolean;
    organizationRelation: AuditOrganizationRelation;
};

const UNKNOWN = 'unknown';
const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CACHED_PROJECTS = 10_000;
const MISSING_PROJECT_TTL_MS = 60_000;
const LOOKUP_TIMEOUT_MS = 2_000;

type CacheEntry = {
    organizationUuid: string | undefined;
    expiresAt: number | undefined;
};

let projectOrganizationLookup: ProjectOrganizationLookup | undefined;
const cache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<string | undefined>>();

export const asUuid = (value: string | undefined): string | undefined =>
    value !== undefined && UUID_PATTERN.test(value)
        ? value.toLowerCase()
        : undefined;

const isDefined = (uuid: string | undefined): uuid is string =>
    uuid !== undefined;

const getOrganizationRelation = (
    actorOrganizationUuid: string | undefined,
    storedOwners: string[],
): AuditOrganizationRelation => {
    const owners = new Set(storedOwners);
    if (actorOrganizationUuid === undefined || owners.size !== 1) {
        return 'unknown';
    }
    return owners.has(actorOrganizationUuid) ? 'same' : 'different';
};

export const createProjectOrganizationLookup =
    (database: Knex): ProjectOrganizationLookup =>
    async (projectUuid) => {
        const row = await database('projects')
            .innerJoin(
                'organizations',
                'organizations.organization_id',
                'projects.organization_id',
            )
            .where('projects.project_uuid', projectUuid)
            .first<{ organization_uuid: string } | undefined>(
                'organizations.organization_uuid',
            );
        return row?.organization_uuid;
    };

/**
 * Registers how the audit logger finds the organization that owns a project.
 * Pass undefined to stop resolving owners.
 */
export const registerAuditProjectOrganizationLookup = (
    lookup: ProjectOrganizationLookup | undefined,
): void => {
    projectOrganizationLookup = lookup;
    cache.clear();
    pending.clear();
};

const remember = (
    projectUuid: string,
    organizationUuid: string | undefined,
): void => {
    if (cache.size >= MAX_CACHED_PROJECTS) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(projectUuid, {
        organizationUuid,
        // A project keeps its organization, so only a miss expires.
        expiresAt:
            organizationUuid === undefined
                ? Date.now() + MISSING_PROJECT_TTL_MS
                : undefined,
    });
};

const fetchProjectOrganization = (
    lookup: ProjectOrganizationLookup,
    projectUuid: string,
): Promise<string | undefined> => {
    const inFlight = pending.get(projectUuid);
    if (inFlight) return inFlight;

    const request = lookup(projectUuid)
        .then((organizationUuid) => {
            remember(projectUuid, organizationUuid);
            return organizationUuid;
        })
        .finally(() => {
            pending.delete(projectUuid);
        });
    pending.set(projectUuid, request);
    return request;
};

const withTimeout = (
    request: Promise<string | undefined>,
): Promise<string | undefined> =>
    new Promise((resolve) => {
        const timer = setTimeout(() => resolve(undefined), LOOKUP_TIMEOUT_MS);
        timer.unref();
        void request
            .then(resolve, () => resolve(undefined))
            .finally(() => clearTimeout(timer));
    });

/**
 * Derives the ownership fields for an audit event from the organization
 * that owns the project, when that is known.
 */
export const getAuditOwnership = (
    event: AuditLogEvent,
    projectOrganizationUuid: string | undefined,
): AuditOwnership => {
    const actorOrganizationUuid = asUuid(event.actor.organizationUuid);
    const resourceOrganizationUuid = asUuid(event.resource.organizationUuid);
    const storedOwners = [
        asUuid(projectOrganizationUuid),
        asUuid(event.resource.storedOwnerOrganizationUuid),
    ].filter(isDefined);
    const knownOrganizations = [
        projectOrganizationUuid,
        resourceOrganizationUuid,
        asUuid(event.resource.storedOwnerOrganizationUuid),
    ].filter(isDefined);

    return {
        ...(projectOrganizationUuid !== undefined && {
            projectOrganizationUuid,
        }),
        ...(actorOrganizationUuid !== undefined &&
            knownOrganizations.length > 0 && {
                crossOrganization: knownOrganizations.some(
                    (uuid) => uuid !== actorOrganizationUuid,
                ),
            }),
        ...(projectOrganizationUuid !== undefined &&
            resourceOrganizationUuid !== undefined && {
                resourceOrganizationMismatch:
                    projectOrganizationUuid !== resourceOrganizationUuid,
            }),
        organizationRelation: getOrganizationRelation(
            actorOrganizationUuid,
            storedOwners,
        ),
    };
};

// A lookup ran. Without an owner the logger cannot confirm that the project
// belongs to the actor's organization, so it never reports `false` unless a
// stored owner confirms it.
const withOwner = (
    event: AuditLogEvent,
    projectOrganizationUuid: string | undefined,
): AuditOwnership => {
    const ownership = getAuditOwnership(event, projectOrganizationUuid);
    if (projectOrganizationUuid !== undefined) return ownership;

    const { crossOrganization, ...rest } = ownership;
    return {
        ...rest,
        projectOrganizationUuid: UNKNOWN,
        ...((crossOrganization === true ||
            (crossOrganization === false &&
                ownership.organizationRelation === 'same')) && {
            crossOrganization,
        }),
    };
};

/**
 * Resolves the ownership fields for an audit event. Returns synchronously
 * unless the project's organization has to be read from the database.
 * Never rejects: a failed or slow lookup leaves the owner as "unknown" and
 * omits `crossOrganization` unless the caller's organization already differs
 * or a stored owner confirms the relation.
 */
export const resolveAuditOwnership = (
    event: AuditLogEvent,
): AuditOwnership | Promise<AuditOwnership> => {
    const projectUuid = asUuid(event.resource.projectUuid);
    if (projectUuid === undefined || projectOrganizationLookup === undefined) {
        return getAuditOwnership(event, undefined);
    }

    const cached = cache.get(projectUuid);
    if (
        cached &&
        (cached.expiresAt === undefined || cached.expiresAt > Date.now())
    ) {
        return withOwner(event, cached.organizationUuid);
    }

    return withTimeout(
        fetchProjectOrganization(projectOrganizationLookup, projectUuid),
    ).then((organizationUuid) => withOwner(event, organizationUuid));
};
