import { DefaultSupportedDbtVersion, WarehouseTypes } from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { renderWithProviders } from '../../../testing/testUtils';
import DbtSettingsForm from '../DbtSettingsForm';
import { FormProvider, useForm } from '../formContext';
import { ProjectFormProvider } from '../ProjectFormProvider';
import { bitbucketDefaultValues, githubDefaultValues } from './defaultValues';
import { dbtFormValidators } from './validators';

const github = vi.hoisted(() => ({
    installationId: '123' as string | undefined,
}));

vi.mock('../../common/GithubIntegration/hooks/useGithubIntegration', () => ({
    useGithubConfig: () => ({
        data: { enabled: true, installationId: github.installationId },
        refetch: vi.fn(),
    }),
    useGitHubRepositories: () => ({
        data: [{ fullName: 'org/repo' }],
        refetch: vi.fn(),
    }),
}));

vi.mock('../../../hooks/useExploreWarehouseConnection', () => ({
    useMixedWarehouseConnectionsEnabled: () => false,
}));
vi.mock('../../../hooks/useProject', () => ({
    useProject: () => ({
        data: {
            warehouseConnection: {
                type: WarehouseTypes.POSTGRES,
                host: 'localhost',
                port: 5432,
                dbname: 'postgres',
                schema: 'public',
            },
        },
    }),
}));
vi.mock('../../../hooks/useWarehouseConnections', () => ({
    useWarehouseConnection: () => ({ data: undefined }),
}));

const submit = vi.fn();

const Harness = ({
    progressive = true,
    bitbucket = false,
    branch = 'main',
    repository = 'org/repo',
}: {
    progressive?: boolean;
    bitbucket?: boolean;
    branch?: string;
    repository?: string;
}) => {
    const form = useForm({
        initialValues: {
            name: 'source',
            dbt: {
                ...(bitbucket ? bitbucketDefaultValues : githubDefaultValues),
                repository,
                branch,
                project_sub_path: '/analytics',
            },
            dbtVersion: DefaultSupportedDbtVersion,
            warehouse: {
                type: WarehouseTypes.POSTGRES as const,
                host: 'localhost',
                port: 5432,
                user: 'postgres',
                password: 'test',
                dbname: 'postgres',
                schema: 'public',
            },
        },
        validate: { dbt: dbtFormValidators },
    });
    return (
        <MemoryRouter>
            <ProjectFormProvider
                isDbtSource
                progressive={progressive}
                revealAfterSignIn={progressive}
                projectUuid="project-uuid"
            >
                <FormProvider form={form}>
                    <form onSubmit={form.onSubmit(submit)}>
                        <DbtSettingsForm disabled={false} />
                        <button type="submit">Submit</button>
                    </form>
                </FormProvider>
            </ProjectFormProvider>
        </MemoryRouter>
    );
};

describe('progressive dbt source form', () => {
    beforeEach(() => {
        submit.mockClear();
        github.installationId = '123';
    });

    it('shows only sign-in and the token switch before GitHub sign-in', () => {
        github.installationId = undefined;
        renderWithProviders(<Harness repository="" />);

        expect(
            screen.getByRole('button', { name: /Sign in with GitHub/ }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', {
                name: 'Use a personal access token',
            }),
        ).toBeInTheDocument();
        expect(screen.getByText('or')).toBeInTheDocument();
        expect(
            screen.queryByRole('textbox', { name: /Repository/ }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Change branch and folder' }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'More settings' }),
        ).not.toBeInTheDocument();
    });

    it('offers GitHub and Bitbucket as tiles', () => {
        renderWithProviders(<Harness />);
        expect(
            screen.getByRole('button', { name: 'GitHub' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Bitbucket' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'GitLab' }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Azure DevOps' }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByLabelText(/^Type/, { selector: 'input' }),
        ).not.toBeInTheDocument();
    });

    it('swaps the authorization method select for a link', async () => {
        const user = userEvent.setup();
        renderWithProviders(<Harness />);
        expect(
            screen.queryByLabelText('Authorization method'),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByLabelText('Personal access token'),
        ).not.toBeInTheDocument();

        await user.click(
            screen.getByRole('button', {
                name: 'Use a personal access token instead',
            }),
        );
        expect(
            screen.getByLabelText('Personal access token'),
        ).toBeInTheDocument();

        await user.click(
            screen.getByRole('button', { name: 'Sign in with GitHub instead' }),
        );
        expect(
            screen.queryByLabelText('Personal access token'),
        ).not.toBeInTheDocument();
        expect(
            screen.getByRole('button', {
                name: 'Use a personal access token instead',
            }),
        ).toBeInTheDocument();
    });

    it.each([false, true])(
        'collapses branch and folder to a summary (Bitbucket: %s)',
        async (bitbucket) => {
            const user = userEvent.setup();
            renderWithProviders(<Harness bitbucket={bitbucket} />);
            expect(
                screen.getByLabelText('Git branch main'),
            ).toBeInTheDocument();
            expect(
                screen.getByLabelText('Project folder /analytics'),
            ).toBeInTheDocument();
            expect(screen.queryByLabelText(/^Branch/)).not.toBeInTheDocument();

            await user.click(
                screen.getByRole('button', {
                    name: 'Change branch and folder',
                }),
            );
            expect(screen.getByLabelText(/^Branch/)).toBeInTheDocument();
            expect(
                screen.getByText('The branch Lightdash reads from.'),
            ).toBeInTheDocument();
            expect(
                screen.getByText(
                    'The folder that holds dbt_project.yml. Use / for the repository root.',
                ),
            ).toBeInTheDocument();
        },
    );

    it('opens branch and folder when the branch is invalid', async () => {
        const user = userEvent.setup();
        renderWithProviders(<Harness branch="my branch" />);
        expect(screen.queryByLabelText(/^Branch/)).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Submit' }));

        await waitFor(() =>
            expect(screen.getByLabelText(/^Branch/)).toBeInTheDocument(),
        );
        expect(submit).not.toHaveBeenCalled();
    });

    it('keeps the target and location under More settings', async () => {
        const user = userEvent.setup();
        renderWithProviders(<Harness />);
        expect(
            screen.queryByText('Advanced configuration options'),
        ).not.toBeInTheDocument();
        expect(screen.getByLabelText('Target name')).not.toBeVisible();
        expect(
            screen.getByText("Where this source's models live"),
        ).not.toBeVisible();

        await user.click(screen.getByRole('button', { name: 'More settings' }));

        await waitFor(() =>
            expect(screen.getByLabelText('Target name')).toBeVisible(),
        );
        expect(
            screen.getByText("Where this source's models live"),
        ).toBeVisible();
    });

    it('keeps the full form when progressive is off', () => {
        renderWithProviders(<Harness progressive={false} />);
        expect(
            screen.getByLabelText('Authorization method', {
                selector: 'input',
            }),
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/^Branch/)).toBeInTheDocument();
        expect(
            screen.getByLabelText(/^Type/, { selector: 'input' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', {
                name: 'Change branch and folder',
            }),
        ).not.toBeInTheDocument();
        expect(screen.getByLabelText('Target name')).toBeVisible();
    });
});
