import { type HealthState } from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultAbility } from '../../../providers/Ability/constants';
import { renderWithProviders } from '../../../testing/testUtils';
import {
    useAppThumbnailDelete,
    useAppThumbnailUrl,
    useAppVersionThumbnailUrl,
} from '../hooks/useAppThumbnail';
import { useCanEditVerifiedDataApp } from '../hooks/useCanEditDataApp';
import AppHeaderActions from './AppHeaderActions';

vi.mock('react-router', () => ({
    useLocation: () => ({ pathname: '/', search: '' }),
    useNavigate: () => vi.fn(),
    useParams: () => ({}),
}));
vi.mock('../hooks/useCanEditDataApp', () => ({
    useCanEditDataApp: vi.fn(),
    useCanEditVerifiedDataApp: vi.fn(),
}));
vi.mock('../hooks/useCanCreateDataApp', () => ({
    useCanCreateDataApp: vi.fn(() => false),
}));
vi.mock('../hooks/useAppThumbnail', () => ({
    useAppThumbnailUrl: vi.fn(() => ({ data: undefined, isError: false })),
    useAppVersionThumbnailUrl: vi.fn(() => ({
        data: undefined,
        isError: false,
    })),
    refreshAppThumbnailQueries: vi.fn(),
    useAppThumbnailDelete: vi.fn(() => ({
        mutateAsync: vi.fn(),
        isLoading: false,
    })),
}));
vi.mock('../hooks/useDuplicateApp', () => ({
    useDuplicateApp: vi.fn(() => ({ mutate: vi.fn(), isLoading: false })),
}));
vi.mock('../hooks/useUpgradeApp', () => ({
    useUpgradeApp: vi.fn(() => ({ mutate: vi.fn(), isLoading: false })),
}));
vi.mock('../../../hooks/useProject', () => ({
    useProject: vi.fn(() => ({ data: undefined })),
}));
// Neither modal opens during these tests (nothing clicks their triggers) —
// stubbed only so their own heavy dependency trees never mount.
vi.mock('../../scheduler/components/SchedulerModals', () => ({
    AppSchedulersModal: () => null,
}));
vi.mock('../../sync/components', () => ({
    AppSyncModal: () => null,
}));

const mockedCanEdit = vi.mocked(useCanEditVerifiedDataApp);

// Matches AppProviderMock's default user fixture (mockUserResponse) —
// hardcoded rather than imported to avoid pulling in a __mocks__ file.
const DEFAULT_ORG_UUID = '172a2270-000f-42be-9c68-c4752c23ae51';

// AppProviderMock shallow-merges this into its full default HealthState, so a
// partial `auth` (cast — AppHeaderActions only reads .auth.google) is enough.
const withGoogleDriveConfigured = (): Partial<HealthState> => ({
    auth: {
        google: {
            oauth2ClientId: 'client-id',
            googleDriveApiKey: 'api-key',
        },
    } as HealthState['auth'],
});

const withGoogleDriveNotConfigured = (): Partial<HealthState> => ({
    auth: {
        google: {
            oauth2ClientId: undefined,
            googleDriveApiKey: undefined,
        },
    } as HealthState['auth'],
});

// `Can` reads the module-level `defaultAbility` singleton (via AbilityContext,
// whose default value IS that singleton) — not AppProviderMock's `user.data`.
// In the real app `PrivateRoute` calls `ability.update(user.abilityRules)` on
// this same instance; tests must do the same instead of passing abilityRules
// through renderWithProviders' `user` mock, which `Can` never reads.
const grantGoogleSheetsAbility = () => {
    defaultAbility.update([
        {
            action: 'manage',
            subject: 'GoogleSheets',
            conditions: { organizationUuid: DEFAULT_ORG_UUID },
        },
    ]);
};

const withScheduledDeliveryPermission = () => ({
    abilityRules: [
        {
            action: 'create' as const,
            subject: 'ScheduledDeliveries' as const,
            conditions: {
                organizationUuid: DEFAULT_ORG_UUID,
                projectUuid: 'project-1',
            },
        },
    ],
});

const baseProps = {
    projectUuid: 'project-1',
    appUuid: 'app-1',
    appName: 'My app',
    appDescription: null,
    appSpaceUuid: null,
    appCreatedByUserUuid: null,
    verification: null,
    latestVersionNumber: 1,
    latestVersionStatus: 'ready' as const,
    onRefresh: vi.fn(),
    refreshAvailable: true,
    network: { open: false, onToggle: vi.fn() },
    onDeleted: vi.fn(),
    onEdit: null,
    shareUrl: null,
    navItem: null,
    askAiItem: null,
    fullscreenToggle: null,
    openUrl: null,
    previewTools: null,
    askAiButton: null,
    captureThumbnail: null,
    capturePreviewScreenshot: null,
    previewVersion: null,
    upgrade: null,
};

const openMenu = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'App actions' }));
};

describe('AppHeaderActions — Google Sheets Sync entry point', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedCanEdit.mockReturnValue(true);
        defaultAbility.update([]);
    });

    afterEach(() => {
        defaultAbility.update([]);
    });

    it('shows delivery actions without edit access when their permissions are granted', async () => {
        mockedCanEdit.mockReturnValue(false);
        grantGoogleSheetsAbility();
        renderWithProviders(<AppHeaderActions {...baseProps} />, {
            health: withGoogleDriveConfigured(),
            user: withScheduledDeliveryPermission(),
        });

        await openMenu();

        // The gate reads an async health query — findBy polls until it has
        // resolved instead of racing the first render.
        expect(
            await screen.findByText('Google Sheets Sync'),
        ).toBeInTheDocument();
        expect(screen.getByText('Schedule delivery')).toBeInTheDocument();
    });

    it('hides the entry when Google Drive is not configured, but keeps Schedule delivery', async () => {
        grantGoogleSheetsAbility();
        renderWithProviders(<AppHeaderActions {...baseProps} />, {
            health: withGoogleDriveNotConfigured(),
            user: withScheduledDeliveryPermission(),
        });

        await openMenu();
        // Wait for the async health query to settle before asserting absence.
        await screen.findByText('Schedule delivery');

        expect(
            screen.queryByText('Google Sheets Sync'),
        ).not.toBeInTheDocument();
    });

    it('hides the entry when the GoogleSheets ability is not granted', async () => {
        // No grantGoogleSheetsAbility() call — defaultAbility stays empty.
        renderWithProviders(<AppHeaderActions {...baseProps} />, {
            health: withGoogleDriveConfigured(),
            user: withScheduledDeliveryPermission(),
        });

        await openMenu();
        await screen.findByText('Schedule delivery');

        expect(
            screen.queryByText('Google Sheets Sync'),
        ).not.toBeInTheDocument();
    });

    it('hides delivery actions when ScheduledDeliveries is not granted', async () => {
        mockedCanEdit.mockReturnValue(false);
        grantGoogleSheetsAbility();

        renderWithProviders(<AppHeaderActions {...baseProps} />, {
            health: withGoogleDriveConfigured(),
        });

        await openMenu();
        await screen.findByRole('menu');

        expect(screen.queryByText('Schedule delivery')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Google Sheets Sync'),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Share' }),
        ).not.toBeInTheDocument();
    });
});

describe('AppHeaderActions: data time', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedCanEdit.mockReturnValue(true);
        defaultAbility.update([]);
    });

    it('shows when the app data is from beside the refresh button', () => {
        renderWithProviders(
            <AppHeaderActions
                {...baseProps}
                dataFrom={new Date(2026, 11, 8, 14, 14)}
            />,
            {
                health: withGoogleDriveNotConfigured(),
                user: withScheduledDeliveryPermission(),
            },
        );

        expect(
            screen.getByText('Data from Dec 8, 2:14 PM'),
        ).toBeInTheDocument();
    });

    it('shows no data time until a query has run', () => {
        renderWithProviders(<AppHeaderActions {...baseProps} />, {
            health: withGoogleDriveNotConfigured(),
            user: withScheduledDeliveryPermission(),
        });

        expect(screen.queryByText(/Data from/)).not.toBeInTheDocument();
    });
});

describe('AppHeaderActions: Share', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedCanEdit.mockReturnValue(true);
        defaultAbility.update([]);
    });

    it('shows the link in the share menu without deliveries', async () => {
        const user = userEvent.setup();
        renderWithProviders(
            <AppHeaderActions
                {...baseProps}
                shareUrl="https://example.com/app"
            />,
            {
                health: withGoogleDriveNotConfigured(),
                user: withScheduledDeliveryPermission(),
            },
        );

        await user.click(screen.getByRole('button', { name: 'Share' }));
        expect(await screen.findByText('Copy link')).toBeInTheDocument();
        expect(screen.queryByText('Schedule delivery')).not.toBeInTheDocument();
    });
});

describe('AppHeaderActions — Remove thumbnail', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedCanEdit.mockReturnValue(true);
        vi.mocked(useAppThumbnailUrl).mockReturnValue({
            data: { thumbnailUrl: 'https://example.com/thumbnail.png' },
            isError: false,
        } as ReturnType<typeof useAppThumbnailUrl>);
        vi.mocked(useAppVersionThumbnailUrl).mockReturnValue({
            data: { thumbnailUrl: 'https://example.com/version.png' },
            isError: false,
        } as ReturnType<typeof useAppVersionThumbnailUrl>);
    });

    const removeThumbnailWhileViewing = async (
        previewVersion: number | null,
    ) => {
        const deleteThumbnail = vi.fn().mockResolvedValue(undefined);
        vi.mocked(useAppThumbnailDelete).mockReturnValue({
            mutateAsync: deleteThumbnail,
            isLoading: false,
        } as unknown as ReturnType<typeof useAppThumbnailDelete>);
        renderWithProviders(
            <AppHeaderActions
                {...baseProps}
                captureThumbnail={{ onCapture: vi.fn(), disabled: false }}
                previewVersion={previewVersion}
            />,
        );

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'App actions' }));
        await user.click(await screen.findByText('Remove thumbnail'));
        return deleteThumbnail;
    };

    it('removes the thumbnail of the version on screen', async () => {
        const deleteThumbnail = await removeThumbnailWhileViewing(2);

        expect(deleteThumbnail).toHaveBeenCalledWith({
            projectUuid: 'project-1',
            appUuid: 'app-1',
            version: 2,
        });
    });

    it('offers no removal for an older version on screen that has no thumbnail', async () => {
        vi.mocked(useAppVersionThumbnailUrl).mockReturnValue({
            data: undefined,
            isError: true,
        } as ReturnType<typeof useAppVersionThumbnailUrl>);
        renderWithProviders(
            <AppHeaderActions
                {...baseProps}
                latestVersionNumber={3}
                captureThumbnail={{ onCapture: vi.fn(), disabled: false }}
                previewVersion={2}
            />,
        );

        await openMenu();

        expect(screen.queryByText('Remove thumbnail')).not.toBeInTheDocument();
    });

    it("removes the latest ready version's thumbnail when no version is on screen", async () => {
        const deleteThumbnail = await removeThumbnailWhileViewing(null);

        expect(deleteThumbnail).toHaveBeenCalledWith({
            projectUuid: 'project-1',
            appUuid: 'app-1',
            version: null,
        });
    });
});
