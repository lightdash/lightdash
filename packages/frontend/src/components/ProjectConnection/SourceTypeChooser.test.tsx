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

    it('tells assistive technology why a place is greyed out', async () => {
        const user = userEvent.setup();
        renderWithProviders(
            <SourceTypeChooser onChoose={vi.fn()} formatFirst />,
        );

        PLACES.forEach((name) =>
            expect(place(name)).toHaveAccessibleDescription(
                'Choose a kind of project first.',
            ),
        );

        await user.click(kind('Lightdash YAML'));
        expect(place('GitHub')).not.toHaveAccessibleDescription();
        expect(place('GitHub')).toHaveTextContent(/^GitHub$/);
        ['GitLab', 'Azure DevOps', 'dbt Cloud'].forEach((name) =>
            expect(place(name)).toHaveAccessibleDescription(
                'Not available for Lightdash YAML projects yet.',
            ),
        );
    });

    it('asks its questions as headings', () => {
        renderWithProviders(
            <SourceTypeChooser onChoose={vi.fn()} formatFirst />,
        );

        expect(
            screen.getByRole('heading', {
                name: 'What kind of project is this?',
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('heading', { name: 'Where is this project?' }),
        ).toBeInTheDocument();
    });

    it('starts with the kind of project it is given', () => {
        renderWithProviders(
            <SourceTypeChooser
                onChoose={vi.fn()}
                formatFirst
                initialFormat="lightdash"
            />,
        );

        expect(kind('Lightdash YAML')).toHaveAttribute('aria-pressed', 'true');
        expect(place('GitHub')).toBeEnabled();
    });

    it('offers no local dbt project card unless every place is open', () => {
        renderWithProviders(
            <SourceTypeChooser
                onChoose={vi.fn()}
                formatFirst
                localDbtAllowed
            />,
        );

        expect(
            screen.queryByRole('button', { name: /^Local dbt project/ }),
        ).not.toBeInTheDocument();
    });

    it('enables GitLab, Azure DevOps and dbt Cloud for a dbt project when every place is open', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst allPlaces />,
        );

        await user.click(kind('dbt'));
        PLACES.forEach((name) => expect(place(name)).toBeEnabled());
        PLACES.forEach((name) =>
            expect(place(name)).not.toHaveAccessibleDescription(),
        );
        expect(
            screen.queryByRole('button', { name: /^Local dbt project/ }),
        ).not.toBeInTheDocument();

        await user.click(place('GitLab'));
        expect(onChoose).toHaveBeenLastCalledWith(DbtProjectType.GITLAB, 'dbt');
        await user.click(place('Azure DevOps'));
        expect(onChoose).toHaveBeenLastCalledWith(
            DbtProjectType.AZURE_DEVOPS,
            'dbt',
        );
        await user.click(place('dbt Cloud'));
        expect(onChoose).toHaveBeenLastCalledWith(
            DbtProjectType.DBT_CLOUD_IDE,
            'dbt',
        );
    });

    it('adds a local dbt project card last when the server allows it', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser
                onChoose={onChoose}
                formatFirst
                allPlaces
                localDbtAllowed
            />,
        );

        const places = within(
            screen.getByRole('group', { name: 'Where is this project?' }),
        ).getAllByRole('button');
        expect(places.map((button) => button.textContent)).toEqual([
            ...PLACES,
            'Local dbt project',
            'Lightdash CLI',
        ]);
        expect(place('Local dbt project')).toHaveAccessibleDescription(
            'Choose a kind of project first.',
        );

        await user.click(kind('dbt'));
        await user.click(place('Local dbt project'));
        expect(onChoose).toHaveBeenCalledWith(DbtProjectType.DBT, 'dbt');
    });

    it('keeps the new places greyed out for a Lightdash YAML project', async () => {
        const user = userEvent.setup();
        renderWithProviders(
            <SourceTypeChooser
                onChoose={vi.fn()}
                formatFirst
                allPlaces
                localDbtAllowed
            />,
        );

        await user.click(kind('Lightdash YAML'));
        expect(place('GitHub')).toBeEnabled();
        expect(place('Bitbucket')).toBeEnabled();
        ['GitLab', 'Azure DevOps', 'dbt Cloud', 'Local dbt project'].forEach(
            (name) => {
                expect(place(name)).toBeDisabled();
                expect(place(name)).toHaveAccessibleDescription(
                    'Not available for Lightdash YAML projects yet.',
                );
            },
        );
    });

    it('offers no Lightdash CLI card unless every place is open', () => {
        renderWithProviders(<SourceTypeChooser onChoose={vi.fn()} />);
        expect(
            screen.queryByRole('button', { name: /^Lightdash CLI/ }),
        ).not.toBeInTheDocument();
    });

    it('offers no Lightdash CLI card when it asks for the kind of project without every place', () => {
        renderWithProviders(
            <SourceTypeChooser onChoose={vi.fn()} formatFirst />,
        );
        expect(
            screen.queryByRole('button', { name: /^Lightdash CLI/ }),
        ).not.toBeInTheDocument();
    });

    it('offers a Lightdash CLI card last for both kinds of project when every place is open', async () => {
        const user = userEvent.setup();
        const onChoose = vi.fn();
        renderWithProviders(
            <SourceTypeChooser onChoose={onChoose} formatFirst allPlaces />,
        );

        const places = within(
            screen.getByRole('group', { name: 'Where is this project?' }),
        ).getAllByRole('button');
        expect(places.at(-1)).toHaveTextContent(/^Lightdash CLI$/);
        expect(place('Lightdash CLI')).toBeDisabled();
        expect(place('Lightdash CLI')).toHaveAccessibleDescription(
            'Choose a kind of project first.',
        );

        await user.click(kind('dbt'));
        expect(place('Lightdash CLI')).toBeEnabled();
        expect(place('Lightdash CLI')).not.toHaveAccessibleDescription();
        await user.click(place('Lightdash CLI'));
        expect(onChoose).toHaveBeenLastCalledWith(DbtProjectType.NONE, 'dbt');

        await user.click(kind('Lightdash YAML'));
        expect(place('Lightdash CLI')).toBeEnabled();
        await user.click(place('Lightdash CLI'));
        expect(onChoose).toHaveBeenLastCalledWith(
            DbtProjectType.NONE,
            'lightdash',
        );
    });

    it('shows a terminal icon on the Lightdash CLI card', () => {
        renderWithProviders(
            <SourceTypeChooser onChoose={vi.fn()} formatFirst allPlaces />,
        );
        expect(
            place('Lightdash CLI').querySelector('.tabler-icon-terminal-2'),
        ).not.toBeNull();
    });

    it('names a chosen Lightdash CLI source', () => {
        renderWithProviders(
            <ChosenSourceType
                type={DbtProjectType.NONE}
                format="dbt"
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText('Lightdash CLI')).toBeInTheDocument();
    });

    it('names a chosen local dbt project', () => {
        renderWithProviders(
            <ChosenSourceType
                type={DbtProjectType.DBT}
                format="dbt"
                onChange={vi.fn()}
            />,
        );
        expect(screen.getByText('Local dbt project')).toBeInTheDocument();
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
