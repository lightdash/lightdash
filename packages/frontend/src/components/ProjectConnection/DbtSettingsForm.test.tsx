import { DefaultSupportedDbtVersion, WarehouseTypes } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { renderWithProviders } from '../../testing/testUtils';
import {
    githubDefaultValues,
    bitbucketDefaultValues,
} from './DbtForms/defaultValues';
import DbtSettingsForm from './DbtSettingsForm';
import { FormProvider, useForm } from './formContext';
import { ProjectFormProvider } from './ProjectFormProvider';

const useGithubConfig = vi.hoisted(() =>
    vi.fn((_enabled?: boolean) => ({
        data: { enabled: true, installationId: '123' },
    })),
);

vi.mock('../common/GithubIntegration/hooks/useGithubIntegration', () => ({
    useGithubConfig,
    useGitHubRepositories: () => ({ data: [{ fullName: 'org/native' }] }),
}));

const individualDbtSourceCompileEnabled = vi.hoisted(() => vi.fn(() => false));

vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: individualDbtSourceCompileEnabled,
}));

const submit = vi.fn();
const warehouse = {
    type: WarehouseTypes.POSTGRES as const,
    host: 'localhost',
    port: 5432,
    user: 'postgres',
    password: 'test',
    dbname: 'postgres',
    schema: 'public',
};

const FormHarness = ({
    disabled = false,
    isDbtSource = false,
    bitbucket = false,
    hideSemanticLayerFormat = false,
    settingsPage = false,
}: {
    disabled?: boolean;
    isDbtSource?: boolean;
    bitbucket?: boolean;
    hideSemanticLayerFormat?: boolean;
    settingsPage?: boolean;
}) => {
    const form = useForm({
        initialValues: {
            name: 'Existing native project',
            dbt: {
                ...(bitbucket
                    ? {
                          ...bitbucketDefaultValues,
                          username: 'demo',
                          personal_access_token: 'test',
                      }
                    : githubDefaultValues),
                repository: 'org/native',
                branch: 'staging',
                project_sub_path: '/analytics',
                target: 'prod',
                selector: 'tag:lightdash',
            },
            dbtVersion: DefaultSupportedDbtVersion,
            warehouse,
        },
    });
    return (
        <MemoryRouter>
            <ProjectFormProvider
                isDbtSource={isDbtSource}
                hideSemanticLayerFormat={hideSemanticLayerFormat}
            >
                <FormProvider form={form}>
                    <form onSubmit={form.onSubmit(submit)}>
                        <DbtSettingsForm
                            disabled={disabled}
                            settingsPage={settingsPage}
                        />
                        <button type="submit">Submit</button>
                    </form>
                </FormProvider>
            </ProjectFormProvider>
        </MemoryRouter>
    );
};

describe('native GitHub connection form', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        individualDbtSourceCompileEnabled.mockReturnValue(false);
    });

    it.each([false, true])(
        'switches the build format while preserving Git and warehouse values (Bitbucket: %s)',
        async (bitbucket) => {
            const user = userEvent.setup();
            renderWithProviders(<FormHarness bitbucket={bitbucket} />);
            expect(screen.getByLabelText('Target name')).toBeInTheDocument();
            await user.click(
                screen.getByLabelText('Semantic layer format', {
                    selector: 'input',
                }),
            );
            await user.click(
                screen.getByRole('option', { name: 'Native Lightdash YAML' }),
            );
            expect(
                screen.queryByLabelText('Target name'),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByText('dbt version', { exact: false }),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByText('Advanced configuration options'),
            ).not.toBeInTheDocument();
            expect(
                screen.getByText(/containing lightdash.config.yml/),
            ).toBeInTheDocument();
            await user.click(screen.getByRole('button', { name: 'Submit' }));
            expect(submit).toHaveBeenCalledWith(
                expect.objectContaining({
                    warehouse,
                    dbt: expect.objectContaining({
                        semanticLayer: 'lightdash',
                        repository: 'org/native',
                        branch: 'staging',
                        project_sub_path: '/analytics',
                        ...(!bitbucket
                            ? { installation_id: '123' }
                            : { username: 'demo' }),
                        target: undefined,
                        selector: undefined,
                    }),
                }),
                expect.anything(),
            );
        },
    );

    it('keeps the format disabled when connection editing is forbidden', () => {
        renderWithProviders(<FormHarness disabled />);
        expect(
            screen.getByLabelText('Semantic layer format', {
                selector: 'input',
            }),
        ).toBeDisabled();
    });

    it.each([false, true])(
        'keeps additional dbt sources restricted to dbt builds (Bitbucket: %s)',
        (bitbucket) => {
            renderWithProviders(
                <FormHarness isDbtSource bitbucket={bitbucket} />,
            );
            expect(
                screen.queryByLabelText('Semantic layer format'),
            ).not.toBeInTheDocument();
            expect(screen.getByLabelText('Target name')).toBeInTheDocument();
        },
    );

    it.each([false, true])(
        'lets an additional source be Lightdash YAML when sources compile individually (Bitbucket: %s)',
        async (bitbucket) => {
            individualDbtSourceCompileEnabled.mockReturnValue(true);
            const user = userEvent.setup();
            renderWithProviders(
                <FormHarness isDbtSource bitbucket={bitbucket} />,
            );
            await user.click(
                screen.getByLabelText('Semantic layer format', {
                    selector: 'input',
                }),
            );
            await user.click(
                screen.getByRole('option', { name: 'Native Lightdash YAML' }),
            );
            expect(
                screen.queryByLabelText('Target name'),
            ).not.toBeInTheDocument();
            await user.click(screen.getByRole('button', { name: 'Submit' }));
            expect(submit).toHaveBeenCalledWith(
                expect.objectContaining({
                    dbt: expect.objectContaining({
                        semanticLayer: 'lightdash',
                        repository: 'org/native',
                    }),
                }),
                expect.anything(),
            );
        },
    );

    it.each([false, true])(
        'hides the format when it was chosen before the form (Bitbucket: %s)',
        (bitbucket) => {
            individualDbtSourceCompileEnabled.mockReturnValue(true);
            renderWithProviders(
                <FormHarness
                    isDbtSource
                    hideSemanticLayerFormat
                    bitbucket={bitbucket}
                />,
            );
            expect(
                screen.queryByLabelText('Semantic layer format'),
            ).not.toBeInTheDocument();
        },
    );

    it('does not fetch the GitHub install outside the onboarding repo step', () => {
        renderWithProviders(<FormHarness bitbucket />);
        expect(useGithubConfig).toHaveBeenCalled();
        expect(
            useGithubConfig.mock.calls.every(([enabled]) => enabled === false),
        ).toBe(true);
    });
});

describe('first source settings', () => {
    it('keeps the type select when individual source compilation is off', () => {
        individualDbtSourceCompileEnabled.mockReturnValue(false);
        renderWithProviders(<FormHarness settingsPage />);

        expect(
            screen.getByLabelText(/^Type/, { selector: 'input' }),
        ).toHaveValue('Github');
        expect(
            screen.queryByRole('button', { name: 'GitHub' }),
        ).not.toBeInTheDocument();
    });

    it('offers the same repository cards as an added source and keeps the existing settings', () => {
        individualDbtSourceCompileEnabled.mockReturnValue(true);
        renderWithProviders(<FormHarness settingsPage />);

        expect(
            screen.getByRole('button', { name: 'GitHub' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Bitbucket' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: /manifest/i }),
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/^Branch/)).toHaveValue('staging');
    });
});

describe('additional dbt source type', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        individualDbtSourceCompileEnabled.mockReturnValue(false);
    });

    const apiTokenInput = () =>
        screen.getByLabelText(/^API Token/, { selector: 'input' });

    it('offers GitHub and Bitbucket as source types', async () => {
        const user = userEvent.setup();
        renderWithProviders(<FormHarness isDbtSource />);
        await user.click(screen.getByLabelText(/^Type/, { selector: 'input' }));
        expect(
            screen.getAllByRole('option').map((option) => option.textContent),
        ).toEqual(['Github', 'BitBucket']);
    });

    it.each([
        { localDbtEnabled: true, local: ['dbt local server'] },
        { localDbtEnabled: false, local: [] },
    ])(
        'offers every place when sources compile individually (local dbt allowed: $localDbtEnabled)',
        async ({ localDbtEnabled, local }) => {
            individualDbtSourceCompileEnabled.mockReturnValue(true);
            const user = userEvent.setup();
            renderWithProviders(<FormHarness isDbtSource />, {
                health: { localDbtEnabled },
            });
            await user.click(
                screen.getByLabelText(/^Type/, { selector: 'input' }),
            );
            expect(
                screen
                    .getAllByRole('option')
                    .map((option) => option.textContent),
            ).toEqual([
                'Github',
                'BitBucket',
                'GitLab',
                'Azure DevOps',
                'dbt cloud',
                ...local,
            ]);
        },
    );

    it('asks for an API token when a new source switches to Bitbucket', async () => {
        const user = userEvent.setup();
        renderWithProviders(<FormHarness isDbtSource />);
        await user.click(screen.getByLabelText(/^Type/, { selector: 'input' }));
        await user.click(screen.getByRole('option', { name: 'BitBucket' }));
        expect(apiTokenInput()).toBeRequired();
        expect(screen.getByLabelText(/^Username/)).toBeInTheDocument();
    });

    it('keeps the saved API token optional when editing a Bitbucket source', () => {
        renderWithProviders(<FormHarness isDbtSource bitbucket />);
        expect(apiTokenInput()).not.toBeRequired();
        expect(apiTokenInput()).toHaveAttribute(
            'placeholder',
            '**************',
        );
    });
});
