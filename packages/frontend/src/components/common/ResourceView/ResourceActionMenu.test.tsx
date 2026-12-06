import {
    ChartSourceType,
    ContentReviewRequestType,
    ResourceViewItemType,
    type ResourceViewChartItem,
} from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import ResourceActionMenu from './ResourceActionMenu';

const mocks = vi.hoisted(() => ({
    eligibility: vi.fn(),
    items: vi.fn(),
}));

vi.mock('../../../providers/App/useApp', async () => {
    const { Ability } = await import('@casl/ability');
    return {
        default: () => ({
            user: {
                data: {
                    userUuid: 'user',
                    organizationUuid: 'org',
                    ability: new Ability([
                        { action: 'manage', subject: 'SavedChart' },
                    ]),
                },
            },
            health: { data: undefined, isInitialLoading: false },
        }),
    };
});
vi.mock('../../../hooks/useProject', () => ({
    useProject: () => ({ data: undefined }),
}));
vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project',
}));
vi.mock('../../../hooks/useContentAuthoringEnabled', () => ({
    useContentAuthoringEnabled: () => true,
}));
vi.mock('../../../hooks/useSpaces', () => ({
    useSpaceSummaries: () => ({ data: [] }),
}));
vi.mock('../../../hooks/useContentVerification', () => {
    const mutation = () => ({ mutate: vi.fn(), isLoading: false });
    return {
        useVerifyChartMutation: mutation,
        useUnverifyChartMutation: mutation,
        useVerifyDashboardMutation: mutation,
        useUnverifyDashboardMutation: mutation,
        useVerifyDataAppMutation: mutation,
        useUnverifyDataAppMutation: mutation,
    };
});
vi.mock('../../../features/directAccess', () => ({
    DirectAccessModal: () => null,
    useDirectAccessAvailability: () => ({
        isAvailable: false,
        isLoading: false,
    }),
    useCanManageDirectAccess: () => false,
}));
vi.mock('../../../features/apps/hooks/useDuplicateApp', () => ({
    useDuplicateApp: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../../features/apps/hooks/useDataAppProjectContext', () => ({
    useDataAppProjectContext: () => ({}),
}));
vi.mock(
    '../../../features/apps/components/FavoritePersonalDataAppModal',
    () => ({ FavoritePersonalDataAppModal: () => null }),
);
vi.mock('../../../features/apps/components/PromoteAppModal', () => ({
    PromoteAppModal: () => null,
}));
vi.mock(
    '../../../features/promotion/components/PromotionConfirmDialog',
    () => ({ PromotionConfirmDialog: () => null }),
);
vi.mock('../../../features/promotion/hooks/usePromoteChart', () => ({
    usePromoteChartDiffMutation: () => ({ mutate: vi.fn() }),
    usePromoteMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../../features/promotion/hooks/usePromoteDashboard', () => ({
    usePromoteDashboardDiffMutation: () => ({ mutate: vi.fn() }),
    usePromoteDashboardMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../../providers/Favorites/useFavoritesContext', () => ({
    default: () => null,
}));
vi.mock('../../../ee/features/contentReview', () => ({
    useContentReviewEligibility: (args: { enabled?: boolean }) => {
        mocks.eligibility(args);
        return {
            isAvailable: true,
            requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
            pendingRequest: null,
            // The pending lookup only resolves once the hook is enabled
            canRequest: args.enabled === true,
        };
    },
}));
vi.mock('./ResourceActionMenuItems', () => ({
    ResourceActionMenuItems: (props: unknown) => {
        mocks.items(props);
        return <div>Menu items</div>;
    },
}));

const sharedSpaceChart = {
    type: ResourceViewItemType.CHART,
    data: {
        uuid: 'chart',
        name: 'Weekly revenue',
        slug: 'weekly-revenue',
        spaceUuid: 'finance',
        source: ChartSourceType.DBT_EXPLORE,
        pinnedListUuid: null,
        pinnedListOrder: null,
        verification: null,
        validationErrors: [],
        views: 0,
        firstViewedAt: null,
        updatedAt: new Date('2026-09-01T10:00:00Z'),
        updatedByUser: undefined,
        description: undefined,
    },
} as unknown as ResourceViewChartItem;

// Table and list rows leave the menu uncontrolled, as these tests do
const renderRowMenu = () =>
    renderWithProviders(
        <MemoryRouter>
            <ResourceActionMenu item={sharedSpaceChart} onAction={vi.fn()} />
        </MemoryRouter>,
    );

const lastEligibilityEnabled = () =>
    mocks.eligibility.mock.lastCall?.[0].enabled;

describe('ResourceActionMenu review eligibility', () => {
    beforeEach(() => {
        mocks.eligibility.mockClear();
        mocks.items.mockClear();
    });

    it('does not look up review eligibility for a closed row menu', () => {
        renderRowMenu();

        expect(mocks.eligibility).toHaveBeenCalled();
        expect(lastEligibilityEnabled()).toBe(false);
    });

    it('starts the lookup when the trigger is hovered', () => {
        renderRowMenu();

        fireEvent.mouseEnter(screen.getByRole('button', { name: 'Menu' }));

        expect(lastEligibilityEnabled()).toBe(true);
    });

    it('looks up eligibility when the menu opens and offers the request type', async () => {
        renderRowMenu();

        await userEvent.click(screen.getByRole('button', { name: 'Menu' }));

        expect(lastEligibilityEnabled()).toBe(true);
        expect(screen.getByText('Menu items')).toBeInTheDocument();
        expect(mocks.items).toHaveBeenLastCalledWith(
            expect.objectContaining({
                reviewRequestType: ContentReviewRequestType.VERIFY_IN_PLACE,
            }),
        );
    });
});
