import { WeekDay } from '@lightdash/common';
import type { TestProject } from 'vitest/node';
import { login } from './helpers/auth';
import waitForServerHealth from './helpers/health';
import {
    bigqueryWarehouseConfig,
    createProject,
    deleteProjectsByName,
    getAvailableWarehouseConfigs,
    hasBigqueryCredentials,
    hasSnowflakeCredentials,
    postgresWarehouseConfig,
    snowflakeWarehouseConfig,
    startProjectRefresh,
} from './helpers/projects';
import {
    SharedWarehouseProject,
    sharedWarehouseProjectName,
    TIMEZONE_BIGQUERY_PROJECT,
    TIMEZONE_POSTGRES_PROJECT,
    TIMEZONE_SNOWFLAKE_PROJECT,
} from './helpers/shared-projects';
import { deleteLeftoverTestContent } from './helpers/test-isolation';

// Databricks is excluded to avoid starting serverless compute; Postgres is
// covered by the seed project.
const warehouseEntries = [
    ...getAvailableWarehouseConfigs({
        includePostgres: false,
        includeDatabricks: false,
    }),
    // Owned by the timezone suites, which change its data timezone; keeps
    // those writes off the seed project so they need not trail every other
    // file. Monday start makes row #11 cross a week boundary in Asia/Tokyo.
    { name: TIMEZONE_POSTGRES_PROJECT, config: postgresWarehouseConfig() },
    ...(hasBigqueryCredentials()
        ? [
              {
                  name: TIMEZONE_BIGQUERY_PROJECT,
                  config: {
                      ...bigqueryWarehouseConfig(),
                      startOfWeek: WeekDay.MONDAY,
                  },
              },
          ]
        : []),
    ...(hasSnowflakeCredentials()
        ? [
              {
                  name: TIMEZONE_SNOWFLAKE_PROJECT,
                  config: snowflakeWarehouseConfig(),
              },
          ]
        : []),
];

export default async function setup(project: TestProject) {
    await waitForServerHealth();
    const admin = await login();
    const names = warehouseEntries.map(({ name }) =>
        sharedWarehouseProjectName(name),
    );
    // Clean up projects leaked by an interrupted run (names are not unique)
    await deleteProjectsByName(admin, names);
    // A cancelled run never reaches afterAll; its content would pile up on the preview
    const earlier = await deleteLeftoverTestContent(admin);
    if (earlier.found.length > 0 || earlier.errors.length > 0) {
        process.stderr.write(
            `Deleted test content left by an earlier run:\n${[...earlier.found, ...earlier.errors].join('\n')}\n`,
        );
    }

    const sharedProjects: SharedWarehouseProject[] = await Promise.all(
        warehouseEntries.map(async ({ name, config }) => {
            const projectUuid = await createProject(
                admin,
                sharedWarehouseProjectName(name),
                config,
            );
            const jobUuid = await startProjectRefresh(admin, projectUuid);
            return { name, projectUuid, jobUuid };
        }),
    );
    project.provide('sharedWarehouseProjects', sharedProjects);

    return async () => {
        // A leaked project is removed by the next run's setup, so an
        // unreachable server at teardown must not fail the run.
        await deleteProjectsByName(admin, names).catch((error: unknown) => {
            process.stderr.write(
                `Could not delete shared warehouse projects: ${String(error)}\n`,
            );
        });
        const { found, errors } = await deleteLeftoverTestContent(admin);
        if (found.length > 0) {
            throw new Error(
                `A test file's cleanup missed ${found.length} items, deleted now; remove what each test creates in afterAll:\n${[...found, ...errors].join('\n')}`,
            );
        }
        if (errors.length > 0) {
            process.stderr.write(
                `Could not check for leftover test content:\n${errors.join('\n')}\n`,
            );
        }
    };
}
