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

    test('accepts a project in none of the states', () => {
        expect(() =>
            assertFlagOffCompileSupported({
                dbtConnectionType: DbtProjectType.GITHUB,
                sources: [source()],
            }),
        ).not.toThrow();
    });
});
