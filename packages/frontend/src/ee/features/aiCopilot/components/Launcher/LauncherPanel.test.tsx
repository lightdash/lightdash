import {
    AiAccessRefusalAction,
    AiAccessRefusalReason,
    FeatureFlags,
    type AiAccessRefusal,
    type AiAgentSummary,
    type AiPromptContextItem,
} from '@lightdash/common';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { type ComponentProps, type PropsWithChildren } from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../../../testing/testUtils';
import { store } from '../../store';
import { LAUNCHER_AUTO_AGENT } from './launcherAgentSelection';
import { LauncherPanel } from './LauncherPanel';

type LauncherTestState = {
    refusal: AiAccessRefusal | null;
    isLoading: boolean;
    submit: ReturnType<typeof vi.fn>;
    login: ReturnType<typeof vi.fn>;
    isPickingAgent: boolean;
    untilCreated: boolean | undefined;
    waitingPrompt: string | null;
    waitingImages: Extract<AiPromptContextItem, { type: 'thread_image' }>[];
};
const state = vi.hoisted(
    (): LauncherTestState => ({
        refusal: null,
        isLoading: false,
        submit: vi.fn(),
        login: vi.fn(),
        isPickingAgent: false,
        untilCreated: undefined,
        waitingPrompt: null,
        waitingImages: [],
    }),
);
vi.mock('../../../../../features/aiAccess/api', () => ({
    useMyAiAccess: () => ({
        isAccessRequired: true,
        data: { refusal: state.refusal },
        isLoading: state.isLoading,
        isFetching: false,
    }),
}));
vi.mock('../../../../../hooks/useSnowflake', () => ({
    useSnowflakeAiLoginPopup: () => ({
        mutate: state.login,
        isLoading: false,
        error: null,
    }),
}));
vi.mock('../../../../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: (flag: FeatureFlags) => ({
        data: { enabled: flag === FeatureFlags.AiThreadImages },
    }),
}));
vi.mock('../../../../../hooks/health/useHealth', () => ({
    default: () => ({ data: undefined }),
}));
vi.mock('../../hooks/useAgentSuggestions', () => ({
    useAgentSuggestions: () => ({ data: undefined }),
}));
vi.mock('../../hooks/useDeepResearchAccess', () => ({
    useDeepResearchAccess: () => false,
}));
vi.mock('../../hooks/useAiAgentSqlModeAvailable', () => ({
    useAiAgentSqlModeAvailable: () => false,
}));
vi.mock('../../hooks/useDeepResearch', () => ({
    useHasActiveDeepResearchRun: () => false,
    useStartDeepResearchForThreadMutation: () => ({ mutateAsync: vi.fn() }),
    useStartDeepResearchMutation: () => ({ mutateAsync: vi.fn() }),
    useTrackDeepResearchFollowUp: () => vi.fn(),
}));
vi.mock('../../hooks/usePinnedContext', () => ({
    usePinnedContext: () => ({
        contextInput: [],
        previewItems: [],
        contentMentionItems: [],
        isReady: true,
    }),
}));
vi.mock('../../hooks/useDashboardPageContextCuration', () => ({
    useDashboardPageContextCuration: () => ({
        curateContext: (context: unknown) => context,
        recordSubmittedContext: vi.fn(),
    }),
}));
vi.mock('../../hooks/useRefreshDocumentOnAgentSave', () => ({
    useRefreshDocumentOnAgentSave: () => vi.fn(),
}));
vi.mock('../../hooks/usePendingThreadRefetch', () => ({
    usePendingThreadRefetch: () => ({
        isStreaming: false,
        isThreadPending: false,
    }),
}));
vi.mock('../../hooks/useProjectAiAgents', () => ({
    useProjectAiAgent: () => ({ data: undefined }),
    useCreateAiAgentThreadMessageSteerMutation: () => ({
        mutateAsync: vi.fn(),
    }),
    useInterruptAiAgentThreadMessageMutation: () => ({ mutateAsync: vi.fn() }),
    useCreateAgentThreadMutation: () => ({
        mutateAsync: state.submit,
        isLoading: false,
    }),
    useCreateAgentThreadMessageMutation: () => ({
        mutateAsync: state.submit,
        isLoading: false,
    }),
    useAiAgentThread: () => ({
        data: {
            messages: [],
            user: { uuid: 'b264d83a-9000-426a-85ec-3f9c20f368ce' },
        },
        isLoading: false,
        refetch: vi.fn(),
    }),
}));
vi.mock('./useLauncherDock', () => ({
    useLauncherDock: () => ({ addItem: vi.fn() }),
}));
vi.mock('./useAiAgentLauncherRouter', () => ({
    useAiAgentLauncherRouter: ({ untilCreated }: { untilCreated: boolean }) => {
        state.untilCreated = untilCreated;
        return {
            handleSubmit: state.submit,
            isLocked: state.isPickingAgent,
            isPickingAgent: state.isPickingAgent,
            sortedCandidates: state.isPickingAgent
                ? [
                      {
                          agentUuid: 'agent-2',
                          name: 'Finance agent',
                          description: null,
                          agent: undefined,
                          isRecommended: true,
                      },
                  ]
                : [],
            waiting: state.waitingPrompt
                ? { prompt: state.waitingPrompt, images: state.waitingImages }
                : null,
        };
    },
}));
vi.mock('./LauncherPanelFrame', () => ({
    LauncherPanelFrame: ({ children }: PropsWithChildren) => children,
}));
vi.mock('./PanelHeader', () => ({ PanelHeader: () => null }));
vi.mock('../AiAgentNewThreadMcpConnections', () => ({
    AiAgentNewThreadMcpConnections: () => null,
}));
vi.mock('../ChatElements/AgentChatDisplay', () => ({
    AgentChatDisplay: ({ children }: PropsWithChildren) => children,
}));

const agent = { uuid: 'agent-1', name: 'Data agent' } as AiAgentSummary;
const panel = (
    activeThreadId: string | null,
    selectedAgent: ComponentProps<typeof LauncherPanel>['agent'] = agent,
) => (
    <Provider store={store}>
        <MemoryRouter>
            <LauncherPanel
                projectUuid="project-1"
                agent={selectedAgent}
                agents={[agent]}
                activeThreadId={activeThreadId}
            />
        </MemoryRouter>
    </Provider>
);

describe('LauncherPanel AI access', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.isLoading = false;
        state.isPickingAgent = false;
        state.waitingPrompt = null;
        state.waitingImages = [];
        state.refusal = {
            code: 'ai_access_refused',
            reason: AiAccessRefusalReason.NEEDS_SIGN_IN,
            action: AiAccessRefusalAction.SIGN_IN,
            message: 'Sign in to run agent queries.',
            settingsUrl: null,
            connectUrl: null,
        };
    });

    it('allows images in the new-conversation Auto composer', async () => {
        state.refusal = null;
        renderWithProviders(panel(null, LAUNCHER_AUTO_AGENT));
        await waitFor(() =>
            expect(screen.getByLabelText('Attachments')).toHaveAttribute(
                'accept',
                expect.stringContaining('image/'),
            ),
        );
        // Or the composer would let go of the images at the picker.
        expect(state.untilCreated).toBe(true);
    });

    it.each([null, 'thread-1'])(
        'allows images for specific-agent first and follow-up prompts (%s)',
        async (threadId) => {
            state.refusal = null;
            renderWithProviders(panel(threadId));
            await waitFor(() =>
                expect(screen.getByLabelText('Attachments')).toHaveAttribute(
                    'accept',
                    expect.stringContaining('image/'),
                ),
            );
        },
    );

    it.each([null, 'thread-1'])(
        'shows only a placeholder while loading for %s',
        (threadId) => {
            state.isLoading = true;
            renderWithProviders(panel(threadId));
            expect(
                screen.getByTestId('ai-access-placeholder'),
            ).toBeInTheDocument();
            expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Connect agent' }),
            ).not.toBeInTheDocument();
        },
    );

    it.each([null, 'thread-1'])(
        'gates the composer with an inline sign-in callout for %s',
        (threadId) => {
            renderWithProviders(panel(threadId));
            expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Send message' }),
            ).not.toBeInTheDocument();
            const signIn = screen.getByRole('button', {
                name: 'Connect agent',
            });
            expect(signIn).toBeEnabled();
            expect(
                screen.queryByRole('heading', {
                    name: 'Connect your agent to your warehouse',
                }),
            ).not.toBeInTheDocument();
            expect(state.submit).not.toHaveBeenCalled();
            fireEvent.click(signIn);
            expect(state.login).toHaveBeenCalled();
        },
    );

    it.each([null, 'thread-1'])(
        'restores the composer when the refusal clears for %s',
        async (threadId) => {
            const { rerender } = renderWithProviders(panel(threadId));
            state.refusal = null;
            rerender(panel(threadId));
            await waitFor(() =>
                expect(screen.getByRole('textbox')).toHaveAttribute(
                    'contenteditable',
                    'true',
                ),
            );
            expect(
                screen.queryByRole('button', {
                    name: 'Connect agent',
                }),
            ).not.toBeInTheDocument();
        },
    );
});

describe('LauncherPanel agent picker', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.isLoading = false;
        state.refusal = null;
        state.isPickingAgent = true;
        state.waitingPrompt = 'Why did revenue drop in March?';
        state.waitingImages = [];
    });

    it('shows the message waiting for an agent above the choices', () => {
        renderWithProviders(panel(null));
        expect(screen.getByText('Your message')).toBeInTheDocument();
        expect(
            screen.getByText('Why did revenue drop in March?'),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Choose an agent to send it to'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: /Finance agent/ }),
        ).toBeInTheDocument();
    });

    it('shows the images held with the waiting message', () => {
        state.waitingImages = [
            {
                type: 'thread_image',
                fileUuid: 'image-1',
                fileName: 'march-revenue.png',
                sizeBytes: 1024,
                mediaType: 'image/png',
                width: 800,
                height: 600,
            },
        ];
        renderWithProviders(panel(null, LAUNCHER_AUTO_AGENT));
        expect(screen.getByText('march-revenue.png')).toBeInTheDocument();
    });
});
