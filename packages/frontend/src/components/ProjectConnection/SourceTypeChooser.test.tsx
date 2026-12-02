import { DbtProjectType } from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../testing/testUtils';
import { ChosenSourceType, SourceTypeChooser } from './SourceTypeChooser';

const PLACES = ['GitHub', 'Bitbucket', 'GitLab', 'Azure DevOps', 'dbt Cloud'];

const place = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`^${name}`) });

const kind = (name: string) =>
    within(
        screen.getByRole('group', { name: 'What kind of project is this?' }),
    ).getByRole('button', { name: new RegExp(`^${name}`) });

describe('SourceTypeChooser', () => {
    it('asks only where the dbt project is by default', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(<SourceTypeChooser onChoose={onChoose} />);

        expect(
            screen.getByText('Where is this dbt project?'),
        ).toBeInTheDocument();
        expect(
            screen.queryByText('What kind of project is this?'),
        ).not.toBeInTheDocument();
        expect(place('Bitbucket')).toBeEnabled();
        expect(place('dbt Cloud')).toBeDisabled();
        expect(place('GitHub')).toHaveTextContent('Sign in or use a token');

        await user.click(place('GitHub'));
        expect(onChoose).toHaveBeenCalledWith(DbtProjectType.GITHUB, 'dbt');
    });

    it('shows only a name on each card when it asks for the kind of project', () => {
        renderWithProviders(
            <SourceTypeChooser onChoose={vi.fn()} formatFirst />,
        );

        expect(kind('dbt')).toHaveTextContent(/^dbt$/);
        expect(kind('Lightdash YAML')).toHaveTextContent(/^Lightdash YAML$/);
        PLACES.forEach((name) =>
            expect(place(name)).toHaveTextContent(new RegExp(`^${name}$`)),
        );
    });

    it('shows every place disabled until a kind of project is chosen', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst />,
        );

        expect(screen.getByText('Where is this project?')).toBeInTheDocument();
        PLACES.forEach((name) => expect(place(name)).toBeDisabled());
        expect(kind('dbt')).toHaveAttribute('aria-pressed', 'false');
        expect(kind('Lightdash YAML')).toHaveAttribute('aria-pressed', 'false');

        await user.click(place('GitHub'));
        expect(onChoose).not.toHaveBeenCalled();
    });

    it('enables the places of a dbt project', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst />,
        );

        await user.click(kind('dbt'));
        expect(kind('dbt')).toHaveAttribute('aria-pressed', 'true');
        expect(
            screen.getByText('Where is this dbt project?'),
        ).toBeInTheDocument();
        expect(place('GitHub')).toBeEnabled();
        expect(place('Bitbucket')).toBeEnabled();
        ['GitLab', 'Azure DevOps', 'dbt Cloud'].forEach((name) =>
            expect(place(name)).toBeDisabled(),
        );

        await user.click(place('Bitbucket'));
        expect(onChoose).toHaveBeenCalledWith(DbtProjectType.BITBUCKET, 'dbt');
    });

    it('enables only the places that a Lightdash YAML project can use', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst />,
        );

        await user.click(kind('Lightdash YAML'));
        expect(
            screen.getByText('Where is this Lightdash YAML project?'),
        ).toBeInTheDocument();
        expect(place('GitHub')).toBeEnabled();
        expect(place('Bitbucket')).toBeEnabled();
        ['GitLab', 'Azure DevOps', 'dbt Cloud'].forEach((name) =>
            expect(place(name)).toBeDisabled(),
        );

        await user.click(place('GitHub'));
        expect(onChoose).toHaveBeenCalledWith(
            DbtProjectType.GITHUB,
            'lightdash',
        );
    });

    it('lets the kind of project change before a place is chosen', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst />,
        );

        await user.click(kind('Lightdash YAML'));
        await user.click(kind('dbt'));
        expect(kind('Lightdash YAML')).toHaveAttribute('aria-pressed', 'false');
        await user.click(place('GitHub'));
        expect(onChoose).toHaveBeenCalledWith(DbtProjectType.GITHUB, 'dbt');
    });

    it('shows the chosen kind of project beside the chosen place', () => {
        renderWithProviders(
            <ChosenSourceType
                type={DbtProjectType.GITHUB}
                format="lightdash"
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText('GitHub')).toBeInTheDocument();
        expect(screen.getByText('Lightdash YAML')).toBeInTheDocument();
    });
});
