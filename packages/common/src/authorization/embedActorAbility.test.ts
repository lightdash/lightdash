import { Ability, subject } from '@casl/ability';
import { ScopeGroup } from '../types/scopes';
import { SpaceMemberRole } from '../types/space';
import { limitEmbedActor, limitEmbedActorAbility } from './embedActorAbility';
import { defineUserAbility } from './index';
import {
    ORGANIZATION_ADMIN,
    ORGANIZATION_EDITOR,
    ORGANIZATION_VIEWER,
} from './organizationMemberAbility.mock';
import { parseScope } from './parseScopes';
import { getScopes } from './scopes';
import {
    type AbilityAction,
    type CaslSubjectNames,
    type PossibleAbilities,
} from './types';

const { organizationUuid, userUuid } = ORGANIZATION_ADMIN;
const projectUuid = 'project';
const project = { organizationUuid, projectUuid };
const editableSpace = {
    ...project,
    isPrivate: false,
    access: [{ userUuid, role: SpaceMemberRole.EDITOR }],
};

const admin = defineUserAbility(ORGANIZATION_ADMIN, []);
const editor = defineUserAbility(ORGANIZATION_EDITOR, []);
const viewer = defineUserAbility(ORGANIZATION_VIEWER, []);

const ACTIONS: AbilityAction[] = [
    'create',
    'delete',
    'export',
    'impersonate',
    'manage',
    'promote',
    'update',
    'view',
];

const SUBJECTS = [
    ...new Set(
        getScopes({ isEnterprise: true }).map(
            (scope) => parseScope(scope.name)[1],
        ),
    ),
];

describe('limitEmbedActorAbility', () => {
    it.each([
        ['admin', admin],
        ['editor', editor],
    ])('lets an %s actor save charts and dashboards', (_role, actor) => {
        const limited = limitEmbedActorAbility(actor, 'write');

        expect(
            limited.can('create', subject('SavedChart', { ...editableSpace })),
        ).toBe(true);
        expect(
            limited.can('update', subject('SavedChart', { ...editableSpace })),
        ).toBe(true);
        expect(
            limited.can('create', subject('Dashboard', { ...editableSpace })),
        ).toBe(true);
        expect(
            limited.can('update', subject('Dashboard', { ...editableSpace })),
        ).toBe(true);
    });

    it('lets an actor read content and run explore queries', () => {
        const limited = limitEmbedActorAbility(editor, 'write');

        expect(limited.can('view', subject('Project', { ...project }))).toBe(
            true,
        );
        expect(
            limited.can('view', subject('Dashboard', { ...editableSpace })),
        ).toBe(true);
        expect(limited.can('manage', subject('Explore', { ...project }))).toBe(
            true,
        );
    });

    it.each<[AbilityAction, CaslSubjectNames]>([
        ['delete', 'SavedChart'],
        ['delete', 'Dashboard'],
        ['manage', 'SavedChart'],
        ['manage', 'Dashboard'],
        ['create', 'Space'],
        ['manage', 'Space'],
        ['create', 'ScheduledDeliveries'],
        ['manage', 'ScheduledDeliveries'],
        ['create', 'DataApp'],
        ['manage', 'DataApp'],
        ['manage', 'SqlRunner'],
        ['manage', 'CustomSql'],
        ['manage', 'VerifiedContent'],
        ['manage', 'ContentVerification'],
        ['manage', 'ContentAsCode'],
        ['manage', 'VirtualView'],
        ['update', 'Project'],
        ['manage', 'Project'],
        ['manage', 'CompileProject'],
        ['manage', 'DeployProject'],
        ['manage', 'Organization'],
        ['manage', 'OrganizationMemberProfile'],
        ['manage', 'Group'],
        ['manage', 'InviteLink'],
        ['manage', 'OrganizationWarehouseCredentials'],
        ['manage', 'AiAgent'],
    ])('refuses %s %s for an admin actor', (action, resource) => {
        // Guards the test itself: the role must grant what the allow-list removes.
        expect(admin.can(action, resource)).toBe(true);
        expect(
            limitEmbedActorAbility(admin, 'write').can(action, resource),
        ).toBe(false);
    });

    it.each<[AbilityAction, CaslSubjectNames]>([
        ['manage', 'CustomFields'],
        ['manage', 'CustomSqlTableCalculations'],
        ['manage', 'MergeQuery'],
        ['manage', 'ComposerChart'],
        ['create', 'Document'],
        ['update', 'Document'],
        ['view', 'DataApp'],
    ])('keeps %s %s for an admin actor that writes', (action, resource) => {
        expect(admin.can(action, resource)).toBe(true);
        expect(
            limitEmbedActorAbility(admin, 'write').can(action, resource),
        ).toBe(true);
        expect(
            limitEmbedActorAbility(admin, 'read').can(action, resource),
        ).toBe(false);
    });

    it('splits rules that list several actions or subjects', () => {
        const limited = limitEmbedActorAbility(
            new Ability<PossibleAbilities>([
                { action: ['view', 'delete'], subject: ['Dashboard', 'Space'] },
            ]),
            'write',
        );

        expect(limited.can('view', 'Dashboard')).toBe(true);
        expect(limited.can('view', 'Space')).toBe(true);
        expect(limited.can('delete', 'Dashboard')).toBe(false);
        expect(limited.can('delete', 'Space')).toBe(false);
    });

    it('keeps the conditions of the actor role', () => {
        const limited = limitEmbedActorAbility(editor, 'write');

        expect(
            limited.can(
                'create',
                subject('SavedChart', {
                    ...editableSpace,
                    organizationUuid: 'another-organization',
                }),
            ),
        ).toBe(false);
        expect(
            limited.can(
                'view',
                subject('Dashboard', {
                    ...project,
                    isPrivate: true,
                    access: [],
                }),
            ),
        ).toBe(false);
    });

    it.each([
        ['admin', admin, 'write'],
        ['editor', editor, 'write'],
        ['viewer', viewer, 'write'],
        ['admin', admin, 'read'],
        ['viewer', viewer, 'read'],
    ] as const)(
        'never grants an %s actor more than its role',
        (_role, actor, access) => {
            const limited = limitEmbedActorAbility(actor, access);
            const widened = SUBJECTS.flatMap((resource) =>
                ACTIONS.filter(
                    (action) =>
                        limited.can(action, resource) &&
                        !actor.can(action, resource),
                ).map((action) => `${action}:${resource}`),
            );

            expect(limited.rules.length).toBeGreaterThan(0);
            expect(widened).toEqual([]);
        },
    );

    it.each(['read', 'write'] as const)(
        'keeps every embed capability the actor role holds with %s access',
        (access) => {
            const limited = limitEmbedActorAbility(admin, access);
            const embedScopes = getScopes({ isEnterprise: true }).filter(
                (scope) => scope.group === ScopeGroup.EMBED,
            );

            expect(embedScopes.length).toBeGreaterThan(0);
            embedScopes.forEach((scope) => {
                const [action, resource] = parseScope(scope.name);
                expect(
                    admin.can(action, subject(resource, { ...project })),
                ).toBe(true);
                expect(
                    limited.can(action, subject(resource, { ...project })),
                ).toBe(true);
            });
        },
    );

    describe('read access', () => {
        const limited = limitEmbedActorAbility(admin, 'read');

        it('lets the actor read content', () => {
            expect(
                limited.can('view', subject('Project', { ...project })),
            ).toBe(true);
            expect(
                limited.can('view', subject('Dashboard', { ...editableSpace })),
            ).toBe(true);
            expect(
                limited.can(
                    'view',
                    subject('SavedChart', { ...editableSpace }),
                ),
            ).toBe(true);
            expect(
                limited.can('view', subject('Explore', { ...project })),
            ).toBe(true);
        });

        it.each<[AbilityAction, CaslSubjectNames]>([
            ['create', 'SavedChart'],
            ['update', 'SavedChart'],
            ['create', 'Dashboard'],
            ['update', 'Dashboard'],
            ['manage', 'Explore'],
            ['manage', 'ExportCsv'],
            ['create', 'AiAgentThread'],
            ['view', 'AiAgent'],
        ])('refuses %s %s that write access allows', (action, resource) => {
            expect(
                limitEmbedActorAbility(admin, 'write').can(action, resource),
            ).toBe(true);
            expect(limited.can(action, resource)).toBe(false);
        });
    });

    it('marks the narrowed actor so a reload can narrow it again', () => {
        const actor = limitEmbedActor(
            { ability: admin, abilityRules: admin.rules },
            'read',
        );
        expect(actor.embedActorAccess).toBe('read');
        expect(actor.abilityRules).toBe(actor.ability.rules);
        expect(actor.ability.can('create', 'SavedChart')).toBe(false);
    });
});
