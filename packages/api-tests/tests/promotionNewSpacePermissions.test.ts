import {
    FeatureFlags,
    SEED_ORG_1,
    type ComposerChart,
    type Dashboard,
    type SpaceSummary,
} from '@lightdash/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, type Body } from '../helpers/api-client';
import { login, loginWithEmail, loginWithPermissions } from '../helpers/auth';
import {
    composerChartBody,
    composerSpaceChartBody,
    composerTile,
} from '../helpers/composerDashboard';
import { postgresWarehouseConfig } from '../helpers/projects';
import { testContentName, uniqueName } from '../helpers/test-isolation';

const flagUrl = `/api/v2/feature-flag/${FeatureFlags.ComposerCharts}`;
const rolesUrl = `/api/v2/orgs/${SEED_ORG_1.organization_uuid}/roles`;
const assignmentUrl = (projectUuid: string, userUuid: string) =>
    `/api/v2/projects/${projectUuid}/roles/assignments/user/${userUuid}`;

type ChartOwner = 'dashboard' | 'space';

const upstreamScopes = [
    'view:Project',
    'view:Space',
    'view:Dashboard',
    'view:SavedChart',
    'promote:Dashboard',
    'manage:Dashboard',
    'create:Space',
    'manage:ComposerChart',
];

describe('Promoting a composer dashboard into an upstream space that does not exist yet', () => {
    const projectNames = [
        uniqueName('Promote new space source'),
        uniqueName('Promote new space upstream'),
    ];
    let sourceProjectUuid: string;
    let upstreamProjectUuid: string;
    let admin: ApiClient;
    let memberEmail: string;
    let memberUuid: string;
    let clearFlag = false;
    const roleUuids: Record<'restricted' | 'allowed', string | null> = {
        restricted: null,
        allowed: null,
    };

    const createProject = async (name: string) => {
        const resp = await admin.post<
            Body<{ project: { projectUuid: string } }>
        >('/api/v1/org/projects', {
            name,
            type: 'DEFAULT',
            dbtConnection: {
                target: '',
                environment: [],
                type: 'dbt',
                project_dir: process.env.DBT_PROJECT_DIR,
            },
            dbtVersion: 'v1.12',
            warehouseConnection: postgresWarehouseConfig(),
        });
        expect(resp.status).toBe(200);
        return resp.body.results.project.projectUuid;
    };

    const assign = async (projectUuid: string, roleId: string) => {
        await admin.delete(assignmentUrl(projectUuid, memberUuid), {
            failOnStatusCode: false,
        });
        const resp = await admin.post(assignmentUrl(projectUuid, memberUuid), {
            roleId,
            sendEmail: false,
        });
        expect(resp.status).toBe(200);
    };

    const createSpace = async (projectUuid: string, name: string) => {
        const space = await admin.post<Body<{ uuid: string; name: string }>>(
            `/api/v1/projects/${projectUuid}/spaces`,
            { name, inheritParentPermissions: true },
        );
        expect(space.status).toBe(200);
        return space;
    };

    /**
     * A dashboard with one composer chart, the chart in a space whose path the upstream lacks:
     * the dashboard's own chart in the dashboard's new space, or a space's chart in a new space
     * of its own while the dashboard's space already exists upstream.
     */
    const createSourceDashboard = async (chartOwner: ChartOwner) => {
        const space = await createSpace(
            sourceProjectUuid,
            uniqueName('Promoted space'),
        );
        const chartSpace =
            chartOwner === 'space'
                ? await createSpace(
                      sourceProjectUuid,
                      uniqueName('Promoted chart space'),
                  )
                : space;
        if (chartOwner === 'space') {
            await createSpace(upstreamProjectUuid, space.body.results.name);
        }
        const created = await admin.post<Body<Dashboard>>(
            `/api/v1/projects/${sourceProjectUuid}/dashboards`,
            {
                name: uniqueName('Promoted dashboard'),
                spaceUuid: space.body.results.uuid,
                tiles: [],
                tabs: [],
            },
        );
        expect(created.status).toBe(201);
        const chart = await admin.post<Body<ComposerChart>>(
            `/api/v2/projects/${sourceProjectUuid}/composer-charts`,
            chartOwner === 'dashboard'
                ? composerChartBody(created.body.results.uuid)
                : composerSpaceChartBody(chartSpace.body.results.uuid),
        );
        expect(chart.status).toBe(201);
        const dashboard = await admin.patch<Body<Dashboard>>(
            `/api/v1/dashboards/${created.body.results.uuid}`,
            {
                tiles: [composerTile(chart.body.results.uuid)],
                filters: created.body.results.filters,
                tabs: [],
            },
        );
        expect(dashboard.status).toBe(200);
        return {
            dashboard: dashboard.body.results,
            chartSpace: chartSpace.body.results,
        };
    };

    const upstreamContent = async (
        spaceName: string,
        dashboardName: string,
    ) => {
        const [spaces, dashboards] = await Promise.all([
            admin.get<Body<SpaceSummary[]>>(
                `/api/v1/projects/${upstreamProjectUuid}/spaces`,
            ),
            admin.get<Body<Pick<Dashboard, 'uuid' | 'name'>[]>>(
                `/api/v1/projects/${upstreamProjectUuid}/dashboards`,
            ),
        ]);
        return {
            spaces: spaces.body.results.filter((s) => s.name === spaceName),
            dashboards: dashboards.body.results.filter(
                (d) => d.name === dashboardName,
            ),
        };
    };

    const promote = async (role: string, chartOwner: ChartOwner) => {
        await assign(upstreamProjectUuid, role);
        const member = await loginWithEmail(memberEmail);
        const { dashboard, chartSpace } =
            await createSourceDashboard(chartOwner);
        const diff = await member.get(
            `/api/v1/dashboards/${dashboard.uuid}/promoteDiff`,
            { failOnStatusCode: false },
        );
        const write = await member.post<Body<Dashboard>>(
            `/api/v1/dashboards/${dashboard.uuid}/promote`,
            undefined,
            { failOnStatusCode: false },
        );
        return {
            diff: diff.status,
            write: write.status,
            upstream: await upstreamContent(chartSpace.name, dashboard.name),
        };
    };

    beforeAll(async () => {
        admin = await login();
        const flag = await admin.get<Body<{ enabled: boolean }>>(flagUrl);
        if (!flag.body.results.enabled) {
            expect((await admin.post(flagUrl, { enabled: true })).status).toBe(
                200,
            );
            clearFlag = true;
        }
        [sourceProjectUuid, upstreamProjectUuid] = await Promise.all(
            projectNames.map(createProject),
        );
        expect(
            (
                await admin.patch(
                    `/api/v1/projects/${sourceProjectUuid}/metadata`,
                    { upstreamProjectUuid },
                )
            ).status,
        ).toBe(200);

        for (const kind of ['restricted', 'allowed'] as const) {
            const role = await admin.post<Body<{ roleUuid: string }>>(
                rolesUrl,
                {
                    name: testContentName(`Promote ${kind} role`),
                    description: 'Promote into a new space test role',
                    scopes:
                        kind === 'allowed'
                            ? [...upstreamScopes, 'manage:SavedChart']
                            : upstreamScopes,
                },
            );
            expect(role.status).toBe(201);
            roleUuids[kind] = role.body.results.roleUuid;
        }

        const member = await loginWithPermissions('member', []);
        memberEmail = member.email;
        const user =
            await member.client.get<Body<{ userUuid: string }>>('/api/v1/user');
        memberUuid = user.body.results.userUuid;
        await assign(sourceProjectUuid, 'developer');
    }, 180_000);

    afterAll(async () => {
        const failures: string[] = [];
        if (memberUuid) {
            const deleted = await admin.delete(
                `/api/v1/org/user/${memberUuid}`,
                { failOnStatusCode: false },
            );
            if (deleted.status !== 200) failures.push(`user ${memberUuid}`);
        }
        for (const roleUuid of Object.values(roleUuids)) {
            if (roleUuid) {
                const deleted = await admin.delete(`${rolesUrl}/${roleUuid}`, {
                    failOnStatusCode: false,
                });
                if (deleted.status !== 200) failures.push(`role ${roleUuid}`);
            }
        }
        const projects = await admin.get<
            Body<Array<{ projectUuid: string; name: string }>>
        >('/api/v1/org/projects');
        for (const { projectUuid, name } of projects.body.results) {
            if (projectNames.includes(name)) {
                const deleted = await admin.delete(
                    `/api/v1/org/projects/${projectUuid}`,
                    { failOnStatusCode: false },
                );
                if (deleted.status !== 200) failures.push(`project ${name}`);
            }
        }
        if (clearFlag) {
            const cleared = await admin.delete(flagUrl, {
                failOnStatusCode: false,
            });
            if (cleared.status !== 200) failures.push('composer flag');
        }
        expect(failures).toEqual([]);
    });

    describe.each<ChartOwner>(['dashboard', 'space'])(
        "with the chart the %s's",
        (chartOwner) => {
            it('refuses a role that cannot save charts there at diff and write, and creates nothing upstream', async () => {
                const result = await promote(roleUuids.restricted!, chartOwner);
                expect(result).toEqual({
                    diff: 403,
                    write: 403,
                    upstream: { spaces: [], dashboards: [] },
                });
            });

            it.each([
                ['a custom role that can save charts', 'allowed'],
                ['editor', 'editor'],
                ['developer', 'developer'],
                ['admin', 'admin'],
            ])('lets %s promote', async (_label, role) => {
                const result = await promote(
                    role === 'allowed' ? roleUuids.allowed! : role,
                    chartOwner,
                );
                expect(result).toEqual({
                    diff: 200,
                    write: 200,
                    upstream: {
                        spaces: [expect.anything()],
                        dashboards: [expect.anything()],
                    },
                });
            });
        },
    );
});
