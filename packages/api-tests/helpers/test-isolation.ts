import {
    SEED_ORG_1,
    SEED_PROJECT,
    type Dashboard,
    type Role,
    type RoleAssignment,
    type SpaceSummary,
} from '@lightdash/common';
import { ApiClient, type Body } from './api-client';
import { isTestContentName } from './test-content';

export { isTestContentName, testContentName, uniqueName } from './test-content';

const apiUrl = '/api/v1';

export type LeftoverSweep = { found: string[]; errors: string[] };

/** Deletes spaces, dashboards and roles named by `testContentName`. */
export async function deleteLeftoverTestContent(
    client: ApiClient,
): Promise<LeftoverSweep> {
    const projectUrl = `${apiUrl}/projects/${SEED_PROJECT.project_uuid}`;
    const allowFailure = { failOnStatusCode: false };
    const found: string[] = [];
    const errors: string[] = [];

    const checkedDelete = async (label: string, url: string) => {
        try {
            const { status } = await client.delete(url, allowFailure);
            // A child space goes with its parent, so it may already be gone
            if (status !== 200 && status !== 404) {
                errors.push(`${label}: delete returned ${status}`);
            }
        } catch (error) {
            errors.push(`${label}: ${String(error)}`);
        }
    };
    const remove = async (label: string, url: string) => {
        found.push(label);
        await checkedDelete(label, url);
    };
    const step = async (what: string, run: () => Promise<void>) => {
        try {
            await run();
        } catch (error) {
            errors.push(`${what}: ${String(error)}`);
        }
    };

    await step('spaces', async () => {
        const spaces = await client.get<Body<SpaceSummary[]>>(
            `${projectUrl}/spaces`,
        );
        for (const space of spaces.body.results) {
            if (isTestContentName(space.name)) {
                await remove(
                    `space "${space.name}" (${space.uuid})`,
                    `${projectUrl}/spaces/${space.uuid}`,
                );
            }
        }
    });

    await step('dashboards', async () => {
        const dashboards = await client.get<
            Body<Pick<Dashboard, 'uuid' | 'name'>[]>
        >(`${projectUrl}/dashboards`);
        for (const dashboard of dashboards.body.results) {
            if (isTestContentName(dashboard.name)) {
                await remove(
                    `dashboard "${dashboard.name}" (${dashboard.uuid})`,
                    `${apiUrl}/dashboards/${dashboard.uuid}`,
                );
            }
        }
    });

    await step('roles', async () => {
        const orgRolesUrl = `/api/v2/orgs/${SEED_ORG_1.organization_uuid}/roles`;
        const projectRolesUrl = `/api/v2/projects/${SEED_PROJECT.project_uuid}/roles/assignments`;
        const roles = (await client.get<Body<Role[]>>(orgRolesUrl)).body
            .results;
        const testRoles = roles.filter((role) => isTestContentName(role.name));
        const labels = testRoles.map(
            (role) => `role "${role.name}" (${role.roleUuid})`,
        );
        found.push(...labels);
        if (testRoles.length === 0) return;
        // A role still assigned cannot be deleted
        const assignments = (
            await client.get<Body<RoleAssignment[]>>(projectRolesUrl)
        ).body.results;
        for (const [index, role] of testRoles.entries()) {
            for (const assignment of assignments) {
                if (
                    assignment.roleId === role.roleUuid &&
                    assignment.assigneeType === 'user'
                ) {
                    await checkedDelete(
                        `${labels[index]} assignment of ${assignment.assigneeId}`,
                        `${projectRolesUrl}/user/${assignment.assigneeId}`,
                    );
                }
            }
            await checkedDelete(
                labels[index],
                `${orgRolesUrl}/${role.roleUuid}`,
            );
        }
    });

    return { found, errors };
}

/**
 * Tracks resources created during a test file and provides
 * cleanup in dependency order (charts -> dashboards -> spaces).
 */
export class TestResourceTracker {
    private charts: string[] = [];

    private dashboards: string[] = [];

    private spaces: string[] = [];

    trackChart(uuid: string): void {
        this.charts.push(uuid);
    }

    trackDashboard(uuid: string): void {
        this.dashboards.push(uuid);
    }

    trackSpace(uuid: string): void {
        this.spaces.push(uuid);
    }

    async cleanup(client: ApiClient): Promise<void> {
        for (const uuid of this.charts) {
            await client
                .delete(`${apiUrl}/saved/${uuid}`, {
                    failOnStatusCode: false,
                })
                .catch(() => {});
        }
        for (const uuid of this.dashboards) {
            await client
                .delete(`${apiUrl}/dashboards/${uuid}`, {
                    failOnStatusCode: false,
                })
                .catch(() => {});
        }
        for (const uuid of this.spaces) {
            await client
                .delete(
                    `${apiUrl}/projects/${SEED_PROJECT.project_uuid}/spaces/${uuid}`,
                    { failOnStatusCode: false },
                )
                .catch(() => {});
        }
    }
}
