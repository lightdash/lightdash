import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import SchedulersViewActionMenu from './SchedulersViewActionMenu';
import { type SchedulerItem } from './SchedulersViewUtils';

const userUuid = 'b264d83a-9000-426a-85ec-3f9c20f368ce';
const organizationUuid = '172a2270-000f-42be-9c68-c4752c23ae51';
const projectUuid = 'projectUuid';

vi.mock('../../features/scheduler/hooks/useScheduler', () => ({
    useSendNowSchedulerByUuid: () => ({ mutate: vi.fn() }),
}));

const openMenu = async (
    createdBy: string,
    menuOrganizationUuid: string | null = organizationUuid,
) => {
    renderWithProviders(
        <MemoryRouter>
            <SchedulersViewActionMenu
                item={
                    {
                        schedulerUuid: 'schedulerUuid',
                        savedChartUuid: 'chartUuid',
                        createdBy,
                    } as unknown as SchedulerItem
                }
                projectUuid={projectUuid}
                organizationUuid={menuOrganizationUuid}
                hideReassign
            />
        </MemoryRouter>,
        {
            user: {
                userUuid,
                organizationUuid,
                abilityRules: [
                    {
                        subject: 'ScheduledDeliveries',
                        action: 'manage',
                        conditions: { projectUuid, userUuid },
                    },
                ],
            },
        },
    );
    await userEvent.click(screen.getByRole('button'));
};

describe('SchedulersViewActionMenu', () => {
    it('shows Edit schedule on a delivery the user can manage', async () => {
        await openMenu(userUuid);
        expect(
            await screen.findByRole('menuitem', { name: /Edit schedule/ }),
        ).toBeInTheDocument();
    });

    it("hides Edit schedule on someone else's delivery", async () => {
        await openMenu('ownerUuid');
        expect(
            await screen.findByRole('menuitem', { name: /Send now/ }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('menuitem', { name: /Edit schedule/ }),
        ).not.toBeInTheDocument();
    });

    it('shows Edit schedule on my delivery in the personal deliveries table', async () => {
        await openMenu(userUuid, null);
        expect(
            await screen.findByRole('menuitem', { name: /Edit schedule/ }),
        ).toBeInTheDocument();
    });

    it("hides Edit schedule on someone else's delivery in the personal deliveries table", async () => {
        await openMenu('ownerUuid', null);
        expect(
            await screen.findByRole('menuitem', { name: /Send now/ }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('menuitem', { name: /Edit schedule/ }),
        ).not.toBeInTheDocument();
    });
});
