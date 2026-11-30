import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { type ActionStatus } from '../useRecommendedActions';
import { buildSetupGuide, type SetupGuideFacts } from './setupGuideModel';
import { SidebarSetupGuide } from './SidebarSetupGuide';

const mocks = vi.hoisted(() => ({
    isNewOrg: true,
    canManageProject: true,
    guide: {
        isEligible: true,
        isLoading: false,
        sections: [] as unknown[],
        skipAction: vi.fn(),
        skipRow: vi.fn(),
        restoreAction: vi.fn(),
        restoreRow: vi.fn(),
    },
}));

vi.mock('../../../../../providers/Tracking/useTracking', () => ({
    default: () => ({ track: vi.fn() }),
}));

vi.mock('../../hooks/useIsNewOrg', () => ({
    useIsNewOrg: () => ({ isNewOrg: mocks.isNewOrg, isLoading: false }),
}));

vi.mock('../../hooks/useHomepageAbilities', () => ({
    useCanManageProject: () => mocks.canManageProject,
}));

vi.mock('../useRecommendedActions', () => ({
    useRecommendedActions: () => ({}),
}));

vi.mock('./useSetupGuide', () => ({
    useSetupGuide: () => mocks.guide,
}));

const status = (overrides: Partial<ActionStatus> = {}): ActionStatus => ({
    isVisible: true,
    isComplete: false,
    annotation: null,
    doneIcon: null,
    url: '/setup',
    ctaLabel: 'Set up',
    ...overrides,
});

const fresh: SetupGuideFacts = {
    projectUuid: 'p1',
    statuses: {
        'connect-warehouse': status(),
        'add-semantic-layer': status(),
        'connect-source-control': status({ isVisible: false }),
        'connect-slack': status({ isVisible: false }),
    },
    visibleActions: ['connect-warehouse', 'add-semantic-layer'],
    skippedActions: [],
    skippedRows: [],
    semanticModelCount: 0,
    chartCount: 0,
    chartTypeNames: [],
    semanticStudioUrl: null,
    appSourceNames: [],
    canAddLiveSources: false,
    liveIntegrations: [],
    brand: null,
    teammateCount: 0,
    libraryChartTypes: null,
};

// Warehouse, semantic layer and first chart done; brand and team left
const partlyDone: SetupGuideFacts = {
    ...fresh,
    statuses: {
        ...fresh.statuses,
        'connect-warehouse': status({ isComplete: true }),
    },
    semanticModelCount: 3,
    chartCount: 1,
};

const allDone: SetupGuideFacts = {
    ...partlyDone,
    brand: {
        organizationUuid: 'org-1',
        domain: 'acme.com',
        name: 'Acme',
        description: null,
        logos: [],
        colors: [],
        fonts: [],
        updatedAt: new Date('2026-11-02'),
    },
    teammateCount: 2,
};

const renderSlot = (
    facts: SetupGuideFacts,
    { isSidebarCollapsed = false } = {},
) => {
    mocks.guide.sections = buildSetupGuide(facts);
    return render(
        <MantineProvider>
            <MemoryRouter>
                <SidebarSetupGuide
                    projectUuid="p1"
                    isSidebarCollapsed={isSidebarCollapsed}
                    fallback={<div>Learn card</div>}
                />
            </MemoryRouter>
        </MantineProvider>,
    );
};

beforeEach(() => {
    mocks.isNewOrg = true;
    mocks.canManageProject = true;
    mocks.guide.isEligible = true;
    mocks.guide.isLoading = false;
    mocks.guide.skipRow.mockClear();
    // jsdom lays nothing out, so the popover's focus trap warns it found nothing to focus
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('SidebarSetupGuide', () => {
    it('shows the count and the next open step', () => {
        renderSlot(partlyDone);
        const card = screen.getByRole('region', { name: 'Getting started' });
        expect(within(card).getByText('3 of 5')).toBeInTheDocument();
        expect(
            within(card).getByRole('link', { name: /Apply your brand/ }),
        ).toHaveAttribute('href', '/generalSettings/appearance');
        expect(screen.queryByText('Learn card')).not.toBeInTheDocument();
    });

    it('starts with the first step when nothing is done', () => {
        renderSlot(fresh);
        const card = screen.getByRole('region', { name: 'Getting started' });
        expect(within(card).getByText('0 of 5')).toBeInTheDocument();
        expect(
            within(card).getByRole('link', { name: /Connect your warehouse/ }),
        ).toBeInTheDocument();
    });

    it('opens every step from the count', async () => {
        renderSlot(partlyDone);
        await userEvent.click(
            screen.getByRole('button', { name: /Show all steps/ }),
        );
        const allSteps = await screen.findByLabelText(
            'All getting started steps',
        );
        expect(
            within(allSteps).getByText('Connect your warehouse'),
        ).toBeInTheDocument();
        expect(
            within(allSteps).getByText('Invite your team'),
        ).toBeInTheDocument();
    });

    it('skips the next step from the card', async () => {
        renderSlot(partlyDone);
        await userEvent.click(
            screen.getByRole('button', { name: 'Skip Apply your brand' }),
        );
        expect(mocks.guide.skipRow).toHaveBeenCalledWith('brand');
    });

    it('opens every step from the collapsed rail', async () => {
        renderSlot(partlyDone, { isSidebarCollapsed: true });
        await userEvent.click(
            screen.getByRole('button', {
                name: 'Getting started, 3 of 5 done',
            }),
        );
        expect(
            await screen.findByLabelText('All getting started steps'),
        ).toBeInTheDocument();
    });

    it('gives the slot to the fallback once nothing is left', () => {
        renderSlot(allDone);
        expect(screen.getByText('Learn card')).toBeInTheDocument();
        expect(
            screen.queryByRole('region', { name: 'Getting started' }),
        ).not.toBeInTheDocument();
    });

    it('gives the slot to the fallback outside the setup window', () => {
        mocks.isNewOrg = false;
        renderSlot(partlyDone);
        expect(screen.getByText('Learn card')).toBeInTheDocument();
    });

    it('gives the slot to the fallback for people who cannot manage the project', () => {
        mocks.canManageProject = false;
        renderSlot(partlyDone);
        expect(screen.getByText('Learn card')).toBeInTheDocument();
    });
});
