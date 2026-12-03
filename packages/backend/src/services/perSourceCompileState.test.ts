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
            name: 'a project with no dbt connection of its own and sources',
            dbtConnectionType: DbtProjectType.NONE,
            sources: [source()],
            expected: 'firstSourceRemoved',
        },
        {
            name: 'a first source bound to another connection',
            dbtConnectionType: DbtProjectType.GITHUB,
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
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [source({ dbtConnection: githubConnection('lightdash') })],
            expected: 'lightdashYamlSource',
        },
        ...placedConnections.map(([place, dbtConnection]) => ({
            name: `an additional source in ${place}`,
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [source(), source({ dbtConnection })],
            expected: 'sourceInAnotherPlace',
        })),
        {
            name: 'an additional source that the Lightdash CLI deploys',
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [
                source(),
                source({ dbtConnection: { type: DbtProjectType.NONE } }),
            ],
            expected: 'cliDeployedSource',
        },
    ])('finds $name', ({ dbtConnectionType, sources, expected }) => {
        expect(getPerSourceCompileState({ dbtConnectionType, sources })).toBe(
            expected,
        );
    });

    test.each([
        {
            name: 'a CLI project with no sources',
            dbtConnectionType: DbtProjectType.NONE,
            sources: [],
        },
        {
            name: 'a first source on the original connection and a dbt source',
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [source({ isPrimary: true }), source()],
        },
        {
            name: 'a dbt source with no semantic layer set',
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [source({ dbtConnection: githubConnection() })],
        },
        {
            name: 'a source whose credentials cannot be read',
            dbtConnectionType: DbtProjectType.GITHUB,
            sources: [source({ dbtConnection: null })],
        },
        ...placedConnections.map(([place, dbtConnection]) => ({
            name: `a first source in ${place}`,
            dbtConnectionType: dbtConnection.type,
            sources: [source({ isPrimary: true, dbtConnection }), source()],
        })),
    ])('finds nothing for $name', ({ dbtConnectionType, sources }) => {
        expect(
            getPerSourceCompileState({ dbtConnectionType, sources }),
        ).toBeNull();
    });
});

describe('assertFlagOffCompileSupported', () => {
    test('refuses with one message that names the flag', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                dbtConnectionType: DbtProjectType.NONE,
                sources: [source()],
            }),
        ).toThrow(
            new ParameterError(
                'This project uses per-source compile because its first source was removed. Turn on the feature flag "individual-dbt-source-compile" to refresh it.',
            ),
        );
    });

    test.each(placedConnections)(
        'names a source in %s as the reason',
        (place, dbtConnection) => {
            expect(() =>
                assertFlagOffCompileSupported({
                    dbtConnectionType: DbtProjectType.GITHUB,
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
                dbtConnectionType: DbtProjectType.GITHUB,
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
                dbtConnectionType: DbtProjectType.GITHUB,
                sources: [source()],
            }),
        ).not.toThrow();
    });
});
