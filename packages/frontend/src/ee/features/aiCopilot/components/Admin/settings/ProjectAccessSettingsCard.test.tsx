import { type McpProjectAccess } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../../../../testing/testUtils';
import { ProjectAccessSettingsCard } from './ProjectAccessSettingsCard';

vi.mock('../../../../../../hooks/useProjects', () => ({
    useProjects: () => ({
        isInitialLoading: false,
        isError: false,
        data: [{ projectUuid: 'project-a', name: 'Project A' }],
        refetch: vi.fn(),
    }),
}));

const renderCard = (
    onChange: (policy: McpProjectAccess) => void,
    persistEmptySelection: boolean,
) =>
    renderWithProviders(
        <ProjectAccessSettingsCard
            policy={{ mode: 'all' }}
            settings={{}}
            disabled={false}
            ariaLabel="Project access"
            description="Choose projects"
            emptySelectionWarning="Nothing selected"
            persistEmptySelection={persistEmptySelection}
            onChange={onChange}
        />,
    );

test('saves an empty selection straight away when asked to', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderCard(onChange, true);
    await user.click(
        screen.getByRole('radio', { name: 'Only selected projects' }),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
        mode: 'selected',
        projectUuids: [],
    });
});

test('keeps the selection as a draft until a project is picked otherwise', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderCard(onChange, false);
    await user.click(
        screen.getByRole('radio', { name: 'Only selected projects' }),
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(
        screen.getByText('Select at least one project to apply'),
    ).toBeInTheDocument();
});
