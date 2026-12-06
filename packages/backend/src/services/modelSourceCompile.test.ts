import { DbtProjectType, ParameterError } from '@lightdash/common';
import {
    NO_DBT_CONNECTION_COMPILE_MESSAGE,
    NO_DBT_CONNECTION_MANIFEST_MESSAGE,
} from '../projectAdapters/dbtNoneCredentialsProjectAdapter';
import {
    isNoDbtConnectionError,
    loadModelSourceCompileState,
    serverCompilesModelSources,
} from './modelSourceCompile';

const models = (
    enabled: boolean,
    hasSources: boolean,
    hasServerCompiledSources = hasSources,
) => ({
    featureFlagModel: {
        get: vi.fn(async () => ({ id: 'flag', enabled })),
    },
    projectDbtSourcesModel: {
        hasSources: vi.fn(async () => hasSources),
        hasServerCompiledSources: vi.fn(async () => hasServerCompiledSources),
    },
});

const load = (
    loaded: ReturnType<typeof models>,
    dbtConnectionType: DbtProjectType,
    includeCliDeployedSources?: boolean,
) =>
    loadModelSourceCompileState(loaded, {
        projectUuid: 'project',
        dbtConnectionType,
        userUuid: 'user',
        organizationUuid: 'org',
        includeCliDeployedSources,
    });

describe('loadModelSourceCompileState', () => {
    it('reads nothing for a project with its own dbt connection', async () => {
        const loaded = models(true, true);

        await expect(load(loaded, DbtProjectType.GITHUB)).resolves.toBe(
            'project_connection',
        );
        expect(loaded.featureFlagModel.get).not.toHaveBeenCalled();
        expect(loaded.projectDbtSourcesModel.hasSources).not.toHaveBeenCalled();
        expect(
            loaded.projectDbtSourcesModel.hasServerCompiledSources,
        ).not.toHaveBeenCalled();
    });

    it.each([
        [true, true, 'model_sources'],
        [true, false, 'cli_only'],
        [false, true, 'cli_only'],
    ] as const)(
        'flag %s and sources %s give %s for a project with no dbt connection',
        async (enabled, hasSources, expected) => {
            const loaded = models(enabled, hasSources);

            await expect(load(loaded, DbtProjectType.NONE)).resolves.toBe(
                expected,
            );
            expect(
                loaded.projectDbtSourcesModel.hasServerCompiledSources,
            ).toHaveBeenCalledTimes(enabled ? 1 : 0);
        },
    );

    it('treats a project whose only sources are deployed by the Lightdash CLI as a CLI project', async () => {
        const loaded = models(true, true, false);

        await expect(load(loaded, DbtProjectType.NONE)).resolves.toBe(
            'cli_only',
        );
        expect(loaded.projectDbtSourcesModel.hasSources).not.toHaveBeenCalled();
    });

    it('counts the sources that the Lightdash CLI deploys when asked, with the same read as today', async () => {
        const loaded = models(true, true, false);

        await expect(load(loaded, DbtProjectType.NONE, true)).resolves.toBe(
            'model_sources',
        );
        expect(
            loaded.projectDbtSourcesModel.hasServerCompiledSources,
        ).not.toHaveBeenCalled();
    });
});

describe('serverCompilesModelSources', () => {
    it.each([
        [DbtProjectType.DBT, false, false, true],
        [DbtProjectType.NONE, true, true, true],
        [DbtProjectType.NONE, false, true, false],
        [DbtProjectType.NONE, true, false, false],
    ] as const)(
        '%s with sources %s and flag %s: %s',
        (dbtConnectionType, hasModelSources, enabled, expected) => {
            expect(
                serverCompilesModelSources({
                    dbtConnectionType,
                    hasModelSources,
                    individualDbtSourceCompileEnabled: enabled,
                }),
            ).toBe(expected);
        },
    );
});

describe('isNoDbtConnectionError', () => {
    it('matches only the errors of a project with no dbt connection', () => {
        expect(
            isNoDbtConnectionError(
                new ParameterError(NO_DBT_CONNECTION_COMPILE_MESSAGE),
            ),
        ).toBe(true);
        expect(
            isNoDbtConnectionError(
                new ParameterError(NO_DBT_CONNECTION_MANIFEST_MESSAGE),
            ),
        ).toBe(true);
        expect(isNoDbtConnectionError(new ParameterError('other'))).toBe(false);
        expect(
            isNoDbtConnectionError(
                new Error(NO_DBT_CONNECTION_COMPILE_MESSAGE),
            ),
        ).toBe(false);
    });
});
