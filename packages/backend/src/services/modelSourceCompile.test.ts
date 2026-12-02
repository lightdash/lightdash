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

const models = (enabled: boolean, hasSources: boolean) => ({
    featureFlagModel: {
        get: vi.fn(async () => ({ id: 'flag', enabled })),
    },
    projectDbtSourcesModel: { hasSources: vi.fn(async () => hasSources) },
});

const load = (
    loaded: ReturnType<typeof models>,
    dbtConnectionType: DbtProjectType,
) =>
    loadModelSourceCompileState(loaded, {
        projectUuid: 'project',
        dbtConnectionType,
        userUuid: 'user',
        organizationUuid: 'org',
    });

describe('loadModelSourceCompileState', () => {
    it('reads nothing for a project with its own dbt connection', async () => {
        const loaded = models(true, true);

        await expect(load(loaded, DbtProjectType.GITHUB)).resolves.toBe(
            'project_connection',
        );
        expect(loaded.featureFlagModel.get).not.toHaveBeenCalled();
        expect(loaded.projectDbtSourcesModel.hasSources).not.toHaveBeenCalled();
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
                loaded.projectDbtSourcesModel.hasSources,
            ).toHaveBeenCalledTimes(enabled ? 1 : 0);
        },
    );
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
