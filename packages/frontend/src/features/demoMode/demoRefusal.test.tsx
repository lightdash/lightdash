import { type ApiErrorDetail } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
} from '@testing-library/react';
import { type FC, type PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentSettingsActionBar } from '../../ee/features/aiCopilot/components/AgentSettingsActionBar';
import useToaster from '../../hooks/toaster/useToaster';
import { DEMO_REFUSAL_MESSAGE, setDemoModeActive } from './demoRefusal';

vi.mock('../../ee/providers/Embed/useEmbed', () => ({
    default: () => ({ mode: undefined, dispatchEmbedEvent: vi.fn() }),
}));

const refusal: ApiErrorDetail = {
    name: 'AuthorizationError',
    statusCode: 401,
    message: DEMO_REFUSAL_MESSAGE,
    data: {},
};

const Providers: FC<PropsWithChildren> = ({ children }) => (
    <MantineProvider>
        <ModalsProvider>{children}</ModalsProvider>
    </MantineProvider>
);

const promptText = /This isn't available in this public demo/;

describe('refused writes in demo mode', () => {
    let show: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        show = vi.spyOn(notifications, 'show');
    });

    afterEach(() => {
        cleanup();
        setDemoModeActive(false);
        vi.restoreAllMocks();
    });

    it('opens one book-a-call prompt instead of error toasts', async () => {
        setDemoModeActive(true);
        const { result } = renderHook(() => useToaster(), {
            wrapper: Providers,
        });

        act(() => {
            result.current.showToastApiError({
                title: 'Failed to create space',
                apiError: refusal,
            });
            result.current.addToastError({ apiError: refusal });
        });

        expect(await screen.findAllByText(promptText)).toHaveLength(1);
        expect(show).not.toHaveBeenCalled();

        // One close dismisses it: no second prompt was stacked underneath
        fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
        await waitFor(() =>
            expect(screen.queryByText(promptText)).not.toBeInTheDocument(),
        );
    });

    it('opens the prompt again after it was closed', async () => {
        setDemoModeActive(true);
        const { result } = renderHook(() => useToaster(), {
            wrapper: Providers,
        });

        act(() => result.current.showToastApiError({ apiError: refusal }));
        fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
        await waitFor(() =>
            expect(screen.queryByText(promptText)).not.toBeInTheDocument(),
        );

        act(() => result.current.showToastApiError({ apiError: refusal }));
        expect(await screen.findAllByText(promptText)).toHaveLength(1);
    });

    it('keeps the toast for other errors in demo mode', () => {
        setDemoModeActive(true);
        const { result } = renderHook(() => useToaster(), {
            wrapper: Providers,
        });

        act(() =>
            result.current.showToastApiError({
                apiError: { ...refusal, message: 'Something else' },
            }),
        );

        expect(show).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(promptText)).not.toBeInTheDocument();
    });

    it('keeps the toast outside demo mode', () => {
        const { result } = renderHook(() => useToaster(), {
            wrapper: Providers,
        });

        act(() => result.current.showToastApiError({ apiError: refusal }));

        expect(show).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(promptText)).not.toBeInTheDocument();
    });
});

describe('agent settings action bar', () => {
    const renderBar = (isDemoMode: boolean) =>
        render(
            <MantineProvider>
                <AgentSettingsActionBar
                    mode="edit"
                    isDemoMode={isDemoMode}
                    hasUnsavedChanges={false}
                    isSaving={false}
                    onSave={vi.fn()}
                    onCancel={vi.fn()}
                />
            </MantineProvider>,
        );

    it('reads as an enabled create action in demo mode', () => {
        renderBar(true);
        expect(
            screen.getByRole('button', { name: 'Create agent' }),
        ).toBeEnabled();
    });

    it('keeps Save changes outside demo mode', () => {
        renderBar(false);
        expect(
            screen.getByRole('button', { name: 'Save changes' }),
        ).toBeDisabled();
    });
});
