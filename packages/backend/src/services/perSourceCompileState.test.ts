import { DbtProjectType, ParameterError } from '@lightdash/common';
import {
    assertFlagOffCompileSupported,
    getPerSourceCompileState,
    type PerSourceCompileStateSource,
} from './perSourceCompileState';

const githubConnection = (semanticLayer?: 'dbt' | 'lightdash') =>
    ({
        type: DbtProjectType.GITHUB,
        repository: 'org/repo',
        branch: 'main',
        project_sub_path: '/',
        authorization_method: 'personal_access_token',
        personal_access_token: 'token',
        ...(semanticLayer ? { semanticLayer } : {}),
    }) as PerSourceCompileStateSource['dbtConnection'];

const source = (
    overrides: Partial<PerSourceCompileStateSource> = {},
): PerSourceCompileStateSource => ({
    isPrimary: false,
    dbtConnection: githubConnection('dbt'),
    warehouseConnectionUuid: null,
    ...overrides,
});

const placedConnections: Array<
    [string, NonNullable<PerSourceCompileStateSource['dbtConnection']>]
> = [
    [
        'GitLab',
        {
            type: DbtProjectType.GITLAB,
            personal_access_token: 'token',
            repository: 'acme/finance',
            branch: 'main',
            project_sub_path: '/',
        },
    ],
    [
        'Azure DevOps',
        {
            type: DbtProjectType.AZURE_DEVOPS,
            personal_access_token: 'token',
            organization: 'acme',
            project: 'analytics',
            repository: 'finance',
            branch: 'main',
            project_sub_path: '/',
        },
    ],
    [
        'dbt Cloud',
        {
            type: DbtProjectType.DBT_CLOUD_IDE,
            api_key: 'key',
            environment_id: '1234',
        },
    ],
    [
        'a local dbt folder',
        { type: DbtProjectType.DBT, project_dir: '/usr/app/finance' },
    ],
];

describe('getPerSourceCompileState', () => {
    test.each([
        {
            name: 'a first source bound to another connection',
            sources: [
                source({
                    isPrimary: true,
                    warehouseConnectionUuid: 'replica',
                }),
            ],
            expected: 'firstSourceOnAnotherConnection',
        },
        {
            name: 'a Lightdash YAML additional source',
            sources: [source({ dbtConnection: githubConnection('lightdash') })],
            expected: 'lightdashYamlSource',
        },
        ...placedConnections.map(([place, dbtConnection]) => ({
            name: `an additional source in ${place}`,
            sources: [source(), source({ dbtConnection })],
            expected: 'sourceInAnotherPlace',
        })),
        {
            name: 'an additional source that the Lightdash CLI deploys',
            sources: [
                source(),
                source({ dbtConnection: { type: DbtProjectType.NONE } }),
            ],
            expected: 'cliDeployedSource',
        },
        {
            name: 'a source that the Lightdash CLI deploys in a project with no dbt connection of its own',
            sources: [source({ dbtConnection: { type: DbtProjectType.NONE } })],
            expected: 'cliDeployedSource',
        },
    ])('finds $name', ({ sources, expected }) => {
        expect(getPerSourceCompileState({ sources })).toBe(expected);
    });

    test.each([
        {
            name: 'a CLI project with no sources',
            sources: [],
        },
        {
            name: 'a CLI project with an added GitHub source',
            sources: [source()],
        },
        {
            name: 'a first source on the original connection and a dbt source',
            sources: [source({ isPrimary: true }), source()],
        },
        {
            name: 'a dbt source with no semantic layer set',
            sources: [source({ dbtConnection: githubConnection() })],
        },
        {
            name: 'a source whose credentials cannot be read',
            sources: [source({ dbtConnection: null })],
        },
        ...placedConnections.map(([place, dbtConnection]) => ({
            name: `a first source in ${place}`,
            sources: [source({ isPrimary: true, dbtConnection }), source()],
        })),
    ])('finds nothing for $name', ({ sources }) => {
        expect(getPerSourceCompileState({ sources })).toBeNull();
    });
});

describe('assertFlagOffCompileSupported', () => {
    test('refuses with one message that names the flag', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                sources: [
                    source({
                        isPrimary: true,
                        warehouseConnectionUuid: 'replica',
                    }),
                ],
            }),
        ).toThrow(
            new ParameterError(
                'This project uses per-source compile because its first source runs on another warehouse connection. Turn on the feature flag "individual-dbt-source-compile" to refresh it.',
            ),
        );
    });

    test('leaves a CLI project with an added GitHub source to the compile as before', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                sources: [source()],
            }),
        ).not.toThrow();
    });

    test('names a source that the Lightdash CLI deploys in a project with no dbt connection of its own', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                sources: [
                    source({ dbtConnection: { type: DbtProjectType.NONE } }),
                ],
            }),
        ).toThrow(
            new ParameterError(
                'This project uses per-source compile because it has a source that the Lightdash CLI deploys. Turn on the feature flag "individual-dbt-source-compile" to refresh it.',
            ),
        );
    });

    test.each(placedConnections)(
        'names a source in %s as the reason',
        (place, dbtConnection) => {
            expect(() =>
                assertFlagOffCompileSupported({
                    sources: [source(), source({ dbtConnection })],
                }),
            ).toThrow(
                new ParameterError(
                    `This project uses per-source compile because it has a source in ${place}. Turn on the feature flag "individual-dbt-source-compile" to refresh it.`,
                ),
            );
        },
    );

    test('names a source that the Lightdash CLI deploys as the reason', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                sources: [
                    source(),
                    source({ dbtConnection: { type: DbtProjectType.NONE } }),
                ],
            }),
        ).toThrow(
            new ParameterError(
                'This project uses per-source compile because it has a source that the Lightdash CLI deploys. Turn on the feature flag "individual-dbt-source-compile" to refresh it.',
            ),
        );
    });

    test('accepts a project in none of the states', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                sources: [source()],
            }),
        ).not.toThrow();
    });
});
