import { type Ability } from '@casl/ability';
import type { Rule as CaslRule } from '@casl/ability/dist/types/Rule';
import { Abilities, ForcedSubject } from '@casl/ability/dist/types/types';
import {
    CaslSubjectNames,
    type Account,
    type AnonymousAccount,
    type ImpersonationContext,
    type ServiceAcctAccount,
    type SessionUser,
} from '@lightdash/common';
import { z } from 'zod';
import {
    createAuditLogEvent,
    type AuditActor,
    type AuditContext,
    type AuditLogEvent,
    type AuditResource,
    type AuditStatusType,
    type CallStackEntry,
} from './auditLog';
import { asUuid } from './auditResourceOwner';
import Logger from './logger';

export type AuditLogger = (event: AuditLogEvent) => void;

/**
 * @deprecated Use Account type directly with createAuditedAbility() in BaseService.
 * Kept for backward compatibility during migration.
 */
export type AuditableUser = Pick<
    SessionUser,
    | 'userUuid'
    | 'email'
    | 'firstName'
    | 'lastName'
    | 'organizationUuid'
    | 'role'
    | 'impersonation'
    | 'serviceAccount'
>;

const GrantProvenanceSchema = z.object({
    grantedVia: z.string(),
    grantSourceUuid: z.string(),
});

type AuditableCaslSubjectObject = ForcedSubject<CaslSubjectNames> & {
    organizationUuid: string;
    projectUuid?: string;
    metadata?: Record<string, unknown>;
    access?: unknown[];
};

type AuditableCaslSubject = AuditableCaslSubjectObject | CaslSubjectNames;

type AuditableBulkCaslSubject = AuditableCaslSubjectObject & {
    metadata: Record<string, unknown>;
};

export type AuditProvenance = {
    storedOwnerOrganizationUuid?: string;
};

type AuditHelperArgs = {
    actor: AuditActor;
    action: string;
    subject: AuditableCaslSubject;
    resource?: AuditResource;
    ip?: string;
    userAgent?: string;
    requestId?: string;
    ruleConditions?: string;
    callStack?: CallStackEntry[];
};

type BulkAuditGroup = {
    allowed: boolean;
    reason?: string;
    resources: AuditResource[];
};

const withStoredOwner = (
    resource: AuditResource,
    provenance: AuditProvenance | undefined,
): AuditResource => {
    const storedOwnerOrganizationUuid = asUuid(
        provenance?.storedOwnerOrganizationUuid,
    );
    return storedOwnerOrganizationUuid === undefined
        ? resource
        : { ...resource, storedOwnerOrganizationUuid };
};

/**
 * Creates an audit actor from an Account (discriminated union by auth type)
 */
export const createActorFromAccount = (account: Account): AuditActor => {
    if (account.isAnonymousUser()) {
        const anonAccount = account as AnonymousAccount;
        return {
            type: 'anonymous' as const,
            uuid: anonAccount.user.id,
            organizationUuid:
                anonAccount.organization.organizationUuid || 'unknown',
        };
    }

    if (account.isServiceAccount()) {
        const svcAccount = account as ServiceAcctAccount;
        const { serviceAccountUuid, serviceAccountDescription } =
            svcAccount.authentication;
        return {
            type: 'service-account',
            uuid: serviceAccountUuid,
            description: serviceAccountDescription || undefined,
            organizationUuid:
                svcAccount.organization.organizationUuid || 'unknown',
            organizationRole: svcAccount.user.role || 'unknown',
        };
    }

    // Session, PAT, or OAuth users
    const authType = account.authentication.type;
    const actorType =
        authType === 'session' || authType === 'pat' || authType === 'oauth'
            ? authType
            : 'session';

    const user = account.user as {
        userUuid?: string;
        firstName?: string;
        lastName?: string;
        email?: string;
        role?: string;
        id: string;
        impersonation?: ImpersonationContext;
    };

    // Impersonation is only attached to session users; PAT/OAuth/service-account
    // sessions cannot be impersonated.
    const impersonatedBy =
        actorType === 'session' && user.impersonation
            ? {
                  uuid: user.impersonation.adminId,
                  email: user.impersonation.adminEmail,
                  firstName: user.impersonation.adminFirstName,
                  lastName: user.impersonation.adminLastName,
                  role: user.impersonation.adminRole,
              }
            : undefined;

    return {
        type: actorType,
        uuid: user.userUuid || user.id,
        email: user.email || '',
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        organizationUuid: account.organization.organizationUuid || 'unknown',
        organizationRole: user.role || 'unknown',
        // TODO: Add group memberships
        groupMemberships: [],
        ...(impersonatedBy && { impersonatedBy }),
    };
};

/**
 * Creates an audit actor from a SessionUser (legacy support)
 * @deprecated Prefer createActorFromAccount with Account type
 */
export const createActorFromUser = (user: AuditableUser): AuditActor => {
    // Service-account requests stamp `req.user.serviceAccount`, so the legacy
    // SessionUser path can still produce a service-account audit actor.
    if (user.serviceAccount) {
        return {
            type: 'service-account',
            uuid: user.serviceAccount.uuid,
            description: user.serviceAccount.description || undefined,
            organizationUuid: user.organizationUuid || 'unknown',
            organizationRole: user.role || 'unknown',
        };
    }

    // Impersonation is only attached to session users; PAT/OAuth/service-account
    // sessions cannot be impersonated.
    const impersonatedBy = user.impersonation
        ? {
              uuid: user.impersonation.adminId,
              email: user.impersonation.adminEmail,
              firstName: user.impersonation.adminFirstName,
              lastName: user.impersonation.adminLastName,
              role: user.impersonation.adminRole,
          }
        : undefined;

    return {
        type: 'session' as const,
        uuid: user.userUuid,
        email: user.email || '',
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        organizationUuid: user.organizationUuid || '',
        organizationRole: user.role || 'unknown',
        // TODO: Add group memberships
        groupMemberships: [],
        ...(impersonatedBy && { impersonatedBy }),
    };
};

const createResourceFromSubject = (
    subjectArg: AuditableCaslSubject,
): AuditResource => {
    if (typeof subjectArg === 'string') {
        return {
            type: subjectArg,
            organizationUuid: 'unknown',
        };
    }
    return {
        type: subjectArg.__caslSubjectType__ || 'unknown',
        metadata: subjectArg.metadata,
        organizationUuid: subjectArg.organizationUuid || 'unknown',
        projectUuid: subjectArg.projectUuid,
    };
};

const createContextFromArgs = (args: AuditHelperArgs): AuditContext => ({
    ip: args.ip,
    userAgent: args.userAgent,
    requestId: args.requestId,
});

// Helper function to extract conditions from a CASL Rule
const extractRuleConditions = <A extends Abilities, C>(
    rule: CaslRule<A, C> | null,
): string | undefined => {
    if (!rule) return undefined;

    try {
        // Get conditions directly from Rule object's conditions property
        const { conditions } = rule;

        if (conditions && typeof conditions === 'object') {
            return JSON.stringify(conditions);
        }

        return undefined;
    } catch (e) {
        return undefined;
    }
};

export class CaslAuditWrapper<T extends Ability> {
    private wrappedAbility: T;

    private actor: AuditActor;

    private ip?: string;

    private userAgent?: string;

    private requestId?: string;

    private callStack?: CallStackEntry[];

    private auditLogger: AuditLogger;

    private auditEnabled: boolean;

    constructor(
        ability: T,
        actorSource: Account | AuditableUser,
        options?: {
            ip?: string;
            userAgent?: string;
            requestId?: string;
            callStack?: CallStackEntry[];
            auditLogger?: AuditLogger;
            auditEnabled?: boolean;
        },
    ) {
        this.wrappedAbility = ability;

        if ('authentication' in actorSource) {
            this.actor = createActorFromAccount(actorSource as Account);
        } else {
            this.actor = createActorFromUser(actorSource as AuditableUser);
        }

        this.ip = options?.ip;
        this.userAgent = options?.userAgent;
        this.requestId = options?.requestId;
        this.callStack = options?.callStack;
        this.auditLogger = options?.auditLogger || ((_event) => {});
        this.auditEnabled = options?.auditEnabled ?? true;
    }

    private logAbilityCheck(
        args: AuditHelperArgs,
        status: AuditStatusType,
        reason?: string,
    ): void {
        if (!this.auditEnabled) return;

        try {
            const resource =
                args.resource ?? createResourceFromSubject(args.subject);
            const context = createContextFromArgs(args);

            const event = createAuditLogEvent(
                args.actor,
                args.action,
                resource,
                context,
                status,
                reason,
                args.ruleConditions,
                args.callStack,
            );

            this.auditLogger(event);
        } catch (err) {
            Logger.warn('Failed to log audit event', {
                error: err instanceof Error ? err.message : String(err),
                action: args.action,
                subjectType:
                    typeof args.subject === 'string'
                        ? args.subject
                        : args.subject?.__caslSubjectType__,
            });
        }
    }

    private evaluate(action: string, subject: AuditableCaslSubject) {
        const rule = this.wrappedAbility.relevantRuleFor(action, subject);
        return { allowed: Boolean(rule && !rule.inverted), rule };
    }

    private createAuditedResource(
        action: string,
        subject: AuditableCaslSubject,
        allowed: boolean,
    ): AuditResource {
        const resource = createResourceFromSubject(subject);
        if (!allowed || typeof subject === 'string' || !subject.access) {
            return resource;
        }
        const grants = subject.access.flatMap((row) => {
            const provenance = GrantProvenanceSchema.safeParse(row);
            return provenance.success
                ? [{ row, provenance: provenance.data }]
                : [];
        });
        if (grants.length === 0) {
            return resource;
        }
        const baseline = {
            ...subject,
            __caslSubjectType__: subject.__caslSubjectType__,
            access: subject.access.filter(
                (row) => !grants.some((grant) => grant.row === row),
            ),
        };
        if (this.evaluate(action, baseline).allowed) {
            return resource;
        }
        const directGrants = grants
            .flatMap(({ row, provenance }) =>
                this.evaluate(action, {
                    ...baseline,
                    access: [...baseline.access, row],
                }).allowed
                    ? [provenance]
                    : [],
            )
            .filter(
                (grant, index, all) =>
                    all.findIndex(
                        (other) =>
                            other.grantedVia === grant.grantedVia &&
                            other.grantSourceUuid === grant.grantSourceUuid,
                    ) === index,
            );
        if (directGrants.length === 0) {
            return resource;
        }
        return {
            ...resource,
            metadata: { ...resource.metadata, directGrants },
        };
    }

    private check(
        action: string,
        subject: AuditableCaslSubject,
        provenance: AuditProvenance | undefined,
    ): boolean {
        const { allowed, rule } = this.evaluate(action, subject);
        if (!this.auditEnabled) return allowed;

        this.logAbilityCheck(
            {
                actor: this.actor,
                action,
                subject,
                resource: withStoredOwner(
                    this.createAuditedResource(action, subject, allowed),
                    provenance,
                ),
                ip: this.ip,
                userAgent: this.userAgent,
                requestId: this.requestId,
                ruleConditions: extractRuleConditions(rule),
                callStack: this.callStack,
            },
            allowed ? 'allowed' : 'denied',
            rule?.reason,
        );
        return allowed;
    }

    can(action: string, subject: AuditableCaslSubject): boolean {
        return this.check(action, subject, undefined);
    }

    cannot(action: string, subject: AuditableCaslSubject): boolean {
        return !this.can(action, subject);
    }

    withStoredOwner(
        storedOwnerOrganizationUuid: string | null | undefined,
    ): Pick<CaslAuditWrapper<T>, 'can' | 'cannot'> {
        const provenance = {
            storedOwnerOrganizationUuid:
                storedOwnerOrganizationUuid ?? undefined,
        };
        return {
            can: (action, subject) => this.check(action, subject, provenance),
            cannot: (action, subject) =>
                !this.check(action, subject, provenance),
        };
    }

    canBulk(
        action: string,
        subjects: AuditableBulkCaslSubject[],
        provenance?: ReadonlyArray<AuditProvenance | undefined>,
    ): boolean[] {
        const groups = new Map<
            CaslRule<Abilities, unknown> | null,
            Map<string, BulkAuditGroup>
        >();
        const results = subjects.map((subject, index) => {
            const { allowed, rule } = this.evaluate(action, subject);

            if (this.auditEnabled) {
                const resource = withStoredOwner(
                    this.createAuditedResource(action, subject, allowed),
                    provenance?.[index],
                );
                const storedOwnerScope =
                    resource.storedOwnerOrganizationUuid === undefined
                        ? ''
                        : `${resource.storedOwnerOrganizationUuid.toLowerCase()}\0${resource.projectUuid ?? ''}`;
                const scopeKey = `${resource.type}\0${resource.organizationUuid}\0${storedOwnerScope}`;
                const ruleGroups = groups.get(rule);
                const group = ruleGroups?.get(scopeKey);
                if (group) {
                    group.resources.push(resource);
                } else {
                    const newGroup = {
                        allowed,
                        reason: rule?.reason,
                        resources: [resource],
                    };
                    if (ruleGroups) {
                        ruleGroups.set(scopeKey, newGroup);
                    } else {
                        groups.set(rule, new Map([[scopeKey, newGroup]]));
                    }
                }
            }

            return allowed;
        });

        groups.forEach((ruleGroups) =>
            ruleGroups.forEach(({ allowed, reason, resources }) => {
                const [firstResource] = resources;
                const projectUuid = resources.every(
                    (resource) =>
                        resource.projectUuid === firstResource.projectUuid,
                )
                    ? firstResource.projectUuid
                    : undefined;
                const groupSubject: AuditableCaslSubjectObject = {
                    __caslSubjectType__: firstResource.type as CaslSubjectNames,
                    organizationUuid: firstResource.organizationUuid,
                    projectUuid,
                    metadata: {
                        resources: resources.map(
                            ({ metadata }) => metadata ?? {},
                        ),
                    },
                };
                this.logAbilityCheck(
                    {
                        actor: this.actor,
                        action,
                        subject: groupSubject,
                        resource: withStoredOwner(
                            createResourceFromSubject(groupSubject),
                            {
                                storedOwnerOrganizationUuid:
                                    firstResource.storedOwnerOrganizationUuid,
                            },
                        ),
                        ip: this.ip,
                        userAgent: this.userAgent,
                        requestId: this.requestId,
                        callStack: this.callStack,
                    },
                    allowed ? 'allowed' : 'denied',
                    reason,
                );
            }),
        );

        return results;
    }

    // Forward any property access to the wrapped ability
    get rules() {
        return this.wrappedAbility.rules;
    }
}
