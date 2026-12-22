import { SupportedDbtVersions } from '@lightdash/common';
import { ducklakeKillSwitch } from '@lightdash/warehouses';
import * as fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { DbtCliClient } from '../dbtCliClient';
import { LIGHTDASH_PROFILE_NAME, profileFromCredentials } from '../profiles';
import { secretValues, targetCases } from './targets.mock';

// Opt-in: needs a dbt executable with every warehouse adapter installed.
const executables = process.env.LIGHTDASH_TEST_DBT_EXECUTABLES;
const matrix = executables
    ? executables.split(',').map((entry) => {
          const separator = entry.indexOf('=');
          const version = entry.slice(0, separator).trim();
          const executable = entry.slice(separator + 1).trim();
          const dbtVersion = Object.values(SupportedDbtVersions).find(
              (supported) => supported === `v${version}`,
          );
          if (separator < 1 || !executable || !dbtVersion) {
              throw new Error(
                  'LIGHTDASH_TEST_DBT_EXECUTABLES must contain supported version=path pairs',
              );
          }
          return { version, executable: path.resolve(executable), dbtVersion };
      })
    : [];

const PROBED_ENVIRONMENT_VARIABLES = [
    'LIGHTDASH_DBT_PROFILE_VAR_PASSWORD',
    'LIGHTDASH_DBT_PROFILE_VAR_TOKEN',
    'LIGHTDASH_DBT_PROFILE_VAR_PRIVATEKEY',
    'LIGHTDASH_DBT_PROFILE_VAR_PRIVATE_KEY',
    'LIGHTDASH_DBT_PROFILE_VAR_CLIENT_SECRET',
    'LIGHTDASH_DBT_PROFILE_VAR_REFRESH_TOKEN',
    'LIGHTDASH_DBT_PROFILE_VAR_SECRETACCESSKEY',
    'AWS_SECRET_ACCESS_KEY',
];

describe.skipIf(!executables)('placeholder secrets with real dbt', () => {
    describe.each(matrix)('dbt $version', ({ executable, dbtVersion }) => {
        let directory: string;

        beforeEach(async () => {
            vi.spyOn(ducklakeKillSwitch, 'assertEnabled').mockImplementation(
                () => undefined,
            );
            directory = await fs.mkdtemp(
                path.join(os.tmpdir(), 'dbt-placeholder-'),
            );
            await fs.mkdir(path.join(directory, 'models'));
            await fs.writeFile(
                path.join(directory, 'dbt_project.yml'),
                [
                    'name: placeholder_fixture',
                    "version: '1.0'",
                    'config-version: 2',
                    `profile: ${LIGHTDASH_PROFILE_NAME}`,
                ].join('\n'),
            );
            const probes = PROBED_ENVIRONMENT_VARIABLES.map(
                (key) => `'${key}': env_var('${key}', 'absent')`,
            ).join(', ');
            await fs.writeFile(
                path.join(directory, 'models', 'probe.sql'),
                `{{ config(meta={${probes}, 'schema': target.schema}) }}\nselect 1 as id`,
            );
        });

        afterEach(async () => {
            vi.restoreAllMocks();
            await fs.rm(directory, { recursive: true, force: true });
        });

        it.each(targetCases)(
            '$name lists models without a real secret',
            async ({ credentials }) => {
                const { profile, environment } = profileFromCredentials(
                    credentials,
                    directory,
                );
                await fs.writeFile(
                    path.join(directory, 'profiles.yml'),
                    profile,
                );
                const client = new DbtCliClient({
                    dbtProjectDirectory: directory,
                    dbtProfilesDirectory: directory,
                    environment: {},
                    profileEnvironment: environment,
                    environmentVariableAllowlist: [],
                    explicitCredentials: false,
                    profileName: LIGHTDASH_PROFILE_NAME,
                    target: 'prod',
                    dbtVersion,
                    partialParseBaseline: null,
                });
                vi.spyOn(client, 'getDbtExec').mockReturnValue(executable);
                try {
                    const { manifest } = await client.getDbtManifest();
                    expect(
                        manifest.nodes['model.placeholder_fixture.probe'],
                    ).toMatchObject({
                        config: {
                            meta: Object.fromEntries(
                                PROBED_ENVIRONMENT_VARIABLES.map((key) => [
                                    key,
                                    'absent',
                                ]),
                            ),
                        },
                    });
                    const serialized = JSON.stringify(manifest);
                    secretValues(credentials).forEach((secret) =>
                        expect(serialized).not.toContain(`"${secret}"`),
                    );
                } finally {
                    await client.cleanup();
                }
            },
            120_000,
        );
    });
});
