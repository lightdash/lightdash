import { Ability, AbilityBuilder } from '@casl/ability';
import {
    ForbiddenError,
    LightdashMode,
    PrivateReleasesResultsSchema,
    type Account,
    type MemberAbility,
} from '@lightdash/common';
import type { Request } from 'express';
import { fetch as realFetch } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LightdashConfig } from '../../../config/parseConfig';
import type { ServiceRepository } from '../../../services/ServiceRepository';
import { OrgReleasesController } from '../../controllers/OrgReleasesController';
import { ReleasesService } from './ReleasesService';

const sessionOrgUuid = 'session-org-uuid';

const buildAccount = (ability: MemberAbility): Account =>
    ({
        authentication: { type: 'session', source: 'session-cookie' },
        organization: {
            organizationUuid: sessionOrgUuid,
            name: 'Org',
            createdAt: new Date(),
        },
        user: {
            id: 'user-uuid',
            userUuid: 'user-uuid',
            role: 'member',
            isActive: true,
            type: 'registered',
            ability,
            abilityRules: ability.rules,
        },
        isAnonymousUser: () => false,
        isAuthenticated: () => true,
        isJwtUser: () => false,
        isOauthUser: () => false,
        isPatUser: () => false,
        isRegisteredUser: () => true,
        isServiceAccount: () => false,
        isSessionUser: () => true,
    }) as Account;

const ability = (organizationUuid?: string): MemberAbility => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    if (organizationUuid) {
        builder.can('manage', 'Organization', { organizationUuid });
    }
    return builder.build();
};
const admin = buildAccount(ability(sessionOrgUuid));

const buildService = (
    mode = LightdashMode.DEFAULT,
    licenseKey = 'test-license-key',
    baseUrl = 'https://control.example.com',
    enabled = true,
) =>
    new ReleasesService({
        featureFlagModel: { get: vi.fn().mockResolvedValue({ enabled }) },
        lightdashConfig: {
            mode,
            license: { licenseKey },
            roadmap: { baseUrl },
        } as LightdashConfig,
    });

const controller = (service: ReleasesService) =>
    new OrgReleasesController({
        getReleasesService: () => service,
    } as unknown as ServiceRepository);

const release = {
    version: '1.2.3',
    revision: 'a'.repeat(40),
    digest: `sha256:${'b'.repeat(64)}`,
    publishedAt: '2026-12-17T10:20:00Z',
    previousVersion: null,
    changes: null,
};
const change = {
    pr: 336,
    commit: release.revision,
    title: 'Add release settings',
    risk: 'not_flagged',
};
const results = {
    updatedAt: '2026-12-17T10:21:02.345Z',
    cloudVersion: null,
    releases: [release],
};

describe('ReleasesService', () => {
    const fetchMock = vi.fn();
    const respond = (status: number, body: unknown) =>
        fetchMock.mockImplementation(
            async () => new Response(JSON.stringify(body), { status }),
        );

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        vi.stubEnv('LIGHTDASH_PRIVATE_VERSION', undefined);
        respond(200, { status: 'ok', results });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        vi.resetAllMocks();
    });

    it('sends only the license upstream and adds the installed version locally', async () => {
        const installedVersion = '1.2.3-test.build.11.g0123456789ab';
        vi.stubEnv('LIGHTDASH_PRIVATE_VERSION', installedVersion);
        const api = controller(buildService());
        const response = await api.getReleases({ account: admin } as Request);
        expect(response).toEqual({
            status: 'ok',
            results: { ...results, installedVersion },
        });
        expect(api.getHeaders()).toEqual({ 'Cache-Control': 'no-store' });
        expect(fetchMock).toHaveBeenCalledWith(
            'https://control.example.com/api/v1/releases',
            {
                headers: { 'lightdash-license-key': 'test-license-key' },
                redirect: 'manual',
                signal: expect.any(AbortSignal),
            },
        );
    });

    it('accepts registry metadata from Control Center without exposing it to Settings', async () => {
        const registries = [
            {
                repository: 'registry.example.com/org/image',
                signature: 'verified',
            },
        ];
        respond(200, {
            status: 'ok',
            results: { ...results, releases: [{ ...release, registries }] },
        });
        const response = await buildService().getReleases(admin);
        expect(response.releases).toEqual([release]);
    });

    it('preserves the full PR report through the controller and client schema', async () => {
        const releaseSafety = {
            schemaVersion: '2',
            version: 'pr-336',
            compatibility: {
                rollingUpdateSafe: true,
                recommendedStrategy: 'RollingUpdate',
            },
            migrations: { present: false, files: [] },
            api: { rest: { checked: true, breaking: false, changes: [] } },
            upgrade: { minPreviousVersion: null, requiredStops: [] },
            declaredAdvisories: [
                { summary: 'Existing integrations keep working.' },
            ],
        };
        const legacy = {
            ...change,
            pr: 335,
            commit: 'b'.repeat(40),
            risk: 'flagged',
        };
        const changes = [{ ...change, releaseSafety }, legacy];
        respond(200, {
            status: 'ok',
            results: { ...results, releases: [{ ...release, changes }] },
        });
        const response = await controller(buildService()).getReleases({
            account: admin,
        } as Request);
        const parsed = PrivateReleasesResultsSchema.parse(response.results);
        expect(parsed.releases[0].changes).toEqual([
            { ...change, releaseSafety },
            { ...legacy, releaseSafety: null },
        ]);
    });

    it('does not assume an installed version, Cloud version or history', async () => {
        vi.stubEnv('LIGHTDASH_PRIVATE_VERSION', 'unknown');
        respond(200, { status: 'ok', results: { ...results, releases: [] } });
        await expect(buildService().getReleases(admin)).resolves.toEqual({
            ...results,
            releases: [],
            installedVersion: null,
        });
    });

    it('refuses non-admins, cross-org access, cloud and missing licenses before contacting Control Center', async () => {
        await expect(
            buildService().getReleases(buildAccount(ability())),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
            buildService().getReleases(buildAccount(ability('other-org'))),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
            buildService(
                LightdashMode.DEFAULT,
                'key',
                'https://control.example.com',
                false,
            ).getReleases(admin),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
            buildService(LightdashMode.CLOUD_BETA).getReleases(admin),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
            buildService(LightdashMode.DEFAULT, '').getReleases(admin),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses insecure origins', async () => {
        await expect(
            buildService(
                LightdashMode.DEFAULT,
                'test',
                'http://127.0.0.1',
            ).getReleases(admin),
        ).rejects.toMatchObject({ statusCode: 503 });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        [401, 403],
        [403, 403],
        [429, 429],
        [301, 503],
        [502, 503],
    ])(
        'maps upstream %i to %i without leaking error details or returning cached data',
        async (status, statusCode) => {
            const service = buildService();
            await service.getReleases(admin);
            respond(status, { message: 'sensitive' });
            await expect(service.getReleases(admin)).rejects.toMatchObject({
                statusCode,
                message: expect.not.stringContaining('sensitive'),
            });
        },
    );

    it.each([
        { version: '1.2.3;whoami' },
        { revision: 'abc' },
        { digest: 'bad' },
        {
            changes: [
                {
                    ...change,
                    releaseSafety: { schemaVersion: '2', version: 'pr-335' },
                },
            ],
        },
        {
            changes: [
                {
                    ...change,
                    releaseSafety: { schemaVersion: '1', version: 'pr-336' },
                },
            ],
        },
        { publishedAt: 'bad' },
        { version: '1.2.3-test.build.1.gabc' },
        { version: '1.2.3-test.build.1.g0123456789ab;whoami' },
    ])('rejects invalid metadata %o', async (override) => {
        respond(200, {
            status: 'ok',
            results: { ...results, releases: [{ ...release, ...override }] },
        });
        await expect(buildService().getReleases(admin)).rejects.toMatchObject({
            statusCode: 503,
        });
    });

    it('rejects oversized responses and network failures', async () => {
        respond(200, {
            status: 'ok',
            results,
            padding: 'x'.repeat(4 * 1024 * 1024),
        });
        await expect(buildService().getReleases(admin)).rejects.toMatchObject({
            statusCode: 503,
        });
        fetchMock.mockRejectedValueOnce(new Error('test-license-key'));
        await expect(buildService().getReleases(admin)).rejects.toMatchObject({
            statusCode: 503,
            message: expect.not.stringContaining('test-license-key'),
        });
    });
});

it.runIf(process.env.TEST_LOCAL_RELEASES === '1')(
    'reads a release from a local Control Center fixture through the Settings controller',
    async () => {
        vi.stubGlobal('fetch', realFetch);
        try {
            const service = buildService(
                LightdashMode.DEV,
                'sec559-local-only',
                'http://127.0.0.1:48159',
            );
            const response = await controller(service).getReleases({
                account: admin,
            } as Request);
            const { releases, cloudVersion } = response.results;
            expect(releases).toHaveLength(3);
            expect(cloudVersion).toBe(releases[2].version);
            expect(releases[0].previousVersion).toBe(releases[1].version);
            expect(releases[1].previousVersion).toBe(releases[2].version);
            expect(releases[0].changes).toMatchObject([
                { pr: 3, risk: 'flagged' },
            ]);
            expect(JSON.stringify(response)).not.toContain('sec559-local-only');
        } finally {
            vi.unstubAllGlobals();
        }
    },
);
