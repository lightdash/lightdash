import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import SchedulersModal from './SchedulerModal';

const userUuid = 'b264d83a-9000-426a-85ec-3f9c20f368ce';
const organizationUuid = '172a2270-000f-42be-9c68-c4752c23ae51';
const projectUuid = 'projectUuid';
const otherProjectUuid = 'otherProjectUuid';
const delivery = vi.hoisted(() => ({
    createdBy: '',
    projectUuid: null as string | null,
}));

vi.mock('../../../hooks/useActiveProject', () => ({
    useActiveProjectUuid: () => ({ activeProjectUuid: projectUuid }),
}));
vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => projectUuid,
}));
vi.mock('../hooks/useScheduler', () => ({
    useScheduler: () => ({ data: { ...delivery } }),
}));
vi.mock('./SchedulerForm/layout/SchedulerDialog', () => ({
    SchedulerDialog: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('./SchedulerForm/layout/SchedulerList', () => ({
    SchedulerList: () => 'deliveries list',
}));
vi.mock('./SchedulerModalCreateOrEdit', () => ({
    SchedulerModalCreateOrEdit: () => 'edit form',
}));

const onClose = vi.fn();
const modal = (
    <SchedulersModal
        onClose={onClose}
        name="chart"
        resourceUuid="chartUuid"
        createMutation={{} as never}
        schedulersQuery={{} as never}
        isOpen
        initialSchedulerUuid="schedulerUuid"
    />
);

const renderDeepLink = (
    manageConditions: Record<string, string>,
    { canCreate = true }: { canCreate?: boolean } = {},
) =>
    renderWithProviders(modal, {
        user: {
            userUuid,
            organizationUuid,
            abilityRules: [
                {
                    subject: 'ScheduledDeliveries',
                    action: 'manage',
                    conditions: { projectUuid, ...manageConditions },
                },
                {
                    subject: 'ScheduledDeliveries',
                    action: 'create',
                    inverted: !canCreate,
                },
            ],
        },
    });

describe('SchedulersModal deep link', () => {
    beforeEach(() => {
        delivery.projectUuid = null;
        onClose.mockClear();
    });

    it("shows the list instead of the edit form for someone else's delivery", async () => {
        delivery.createdBy = userUuid;
        const { rerender } = renderDeepLink({ userUuid });
        expect(await screen.findByText('edit form')).toBeInTheDocument();

        delivery.createdBy = 'ownerUuid';
        rerender(modal);
        expect(await screen.findByText('deliveries list')).toBeInTheDocument();
        expect(screen.queryByText('edit form')).not.toBeInTheDocument();
    });

    it("opens the edit form on someone else's delivery for an admin", async () => {
        delivery.createdBy = 'ownerUuid';
        renderDeepLink({});

        expect(await screen.findByText('edit form')).toBeInTheDocument();
    });

    it("checks the delivery's own project, not the page's", async () => {
        delivery.createdBy = 'ownerUuid';
        delivery.projectUuid = otherProjectUuid;
        renderDeepLink({});
        expect(await screen.findByText('deliveries list')).toBeInTheDocument();
        expect(screen.queryByText('edit form')).not.toBeInTheDocument();
    });

    it('opens the edit form for a manager of the delivery project only', async () => {
        delivery.createdBy = 'ownerUuid';
        delivery.projectUuid = otherProjectUuid;
        renderWithProviders(modal, {
            user: {
                userUuid,
                organizationUuid,
                abilityRules: [
                    {
                        subject: 'ScheduledDeliveries',
                        action: 'manage',
                        conditions: { projectUuid: otherProjectUuid },
                    },
                ],
            },
        });
        expect(await screen.findByText('edit form')).toBeInTheDocument();
    });

    it("closes instead of listing for a viewer who can't create deliveries", async () => {
        delivery.createdBy = 'ownerUuid';
        renderDeepLink({ userUuid }, { canCreate: false });
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('deliveries list')).not.toBeInTheDocument();
        expect(screen.queryByText('edit form')).not.toBeInTheDocument();
    });

    it("closes when the user can create deliveries only in the delivery's project", async () => {
        delivery.createdBy = 'ownerUuid';
        delivery.projectUuid = otherProjectUuid;
        renderWithProviders(modal, {
            user: {
                userUuid,
                organizationUuid,
                abilityRules: [
                    {
                        subject: 'ScheduledDeliveries',
                        action: 'create',
                        conditions: { projectUuid: otherProjectUuid },
                    },
                ],
            },
        });
        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('deliveries list')).not.toBeInTheDocument();
    });
});
