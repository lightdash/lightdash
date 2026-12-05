import { renderHook } from '@testing-library/react';
import { beforeEach, expect, test, vi, type Mock } from 'vitest';
import {
    agentSummary as agent,
    imageContext,
    imageSnapshot,
} from '../../hooks/routerImageFixtures';
import { type useAiAgentRouterFlow } from '../../hooks/useAiAgentRouterFlow';
import {
    LAUNCHER_AUTO_AGENT,
    type LauncherSelectedAgent,
} from './launcherAgentSelection';
import { useAiAgentLauncherRouter } from './useAiAgentLauncherRouter';

type RouterFlow = ReturnType<typeof useAiAgentRouterFlow>;

const flow = vi.hoisted(
    (): {
        handleSubmit: Mock<RouterFlow['handleSubmit']>;
        submitUntilCreated: Mock<RouterFlow['submitUntilCreated']>;
        phase: RouterFlow['phase'];
    } => ({
        handleSubmit: vi.fn(),
        submitUntilCreated: vi.fn(),
        phase: { kind: 'idle' },
    }),
);

vi.mock('../../hooks/useAiAgentRouterFlow', () => ({
    useAiAgentRouterFlow: () => {
        return {
            confirmPick: vi.fn(),
            handleSubmit: flow.handleSubmit,
            submitUntilCreated: flow.submitUntilCreated,
            isLocked: false,
            isPickingAgent: flow.phase.kind === 'picker',
            isRouting: false,
            phase: flow.phase,
            sortedCandidates: [],
        };
    },
}));

const setup = (
    selectedAgent: NonNullable<LauncherSelectedAgent> = agent,
    { untilCreated = true, isPinnedContextReady = true } = {},
) => {
    const createThreadForAgent =
        vi.fn<
            Parameters<
                typeof useAiAgentLauncherRouter
            >[0]['createThreadForAgent']
        >();
    const { result } = renderHook(() =>
        useAiAgentLauncherRouter({
            agent: selectedAgent,
            agents: [agent],
            contextInput: [],
            createThreadForAgent,
            isCreatingThread: false,
            isPinnedContextReady,
            previewItems: [],
            projectUuid: 'project-1',
            untilCreated,
        }),
    );
    return { result, createThreadForAgent };
};

beforeEach(() => {
    flow.handleSubmit.mockReset();
    flow.submitUntilCreated.mockReset();
    flow.phase = { kind: 'idle' };
});

test('concrete-agent launcher submission waits for creation and returns its result', async () => {
    const { result, createThreadForAgent } = setup();
    createThreadForAgent.mockResolvedValue({ uuid: 'created-thread' });
    await expect(
        result.current.handleSubmit({
            message: 'Recreate this chart',
            toolHints: [],
            context: imageContext,
        }),
    ).resolves.toEqual({ uuid: 'created-thread' });
    expect(createThreadForAgent).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            agentUuid: 'agent-1',
            context: imageContext,
        }),
    );
});

test('concrete-agent launcher creation rejection reaches the composer', async () => {
    const { result, createThreadForAgent } = setup();
    createThreadForAgent.mockRejectedValue(new Error('Creation failed'));
    await expect(
        result.current.handleSubmit({
            message: 'Keep this draft',
            toolHints: [],
            context: imageContext,
        }),
    ).rejects.toThrow('Creation failed');
});

test.each([
    [true, 'submitUntilCreated', 'handleSubmit'],
    [false, 'handleSubmit', 'submitUntilCreated'],
] as const)(
    'auto submission with untilCreated %s goes to the router flow through %s',
    async (untilCreated, used, unused) => {
        const { result, createThreadForAgent } = setup(LAUNCHER_AUTO_AGENT, {
            untilCreated,
        });
        flow[used].mockRejectedValue(new Error('Creation failed'));

        await expect(
            result.current.handleSubmit({
                message: 'Recreate this chart',
                toolHints: [],
                context: imageContext,
                optimisticContext: imageSnapshot,
            }),
        ).rejects.toThrow('Creation failed');

        expect(flow[used]).toHaveBeenCalledExactlyOnceWith({
            message: 'Recreate this chart',
            context: imageContext,
            optimisticContext: imageSnapshot,
            toolHints: [],
        });
        expect(flow[unused]).not.toHaveBeenCalled();
        expect(createThreadForAgent).not.toHaveBeenCalled();
    },
);

test('a submission is rejected while the page context is still loading', async () => {
    const { result } = setup(LAUNCHER_AUTO_AGENT, {
        isPinnedContextReady: false,
    });

    await expect(
        result.current.handleSubmit({ message: 'Too early', toolHints: [] }),
    ).rejects.toThrow('The page context is still loading');
    expect(flow.submitUntilCreated).not.toHaveBeenCalled();
});

test('the message waiting for a pick exposes its held images', () => {
    flow.phase = {
        kind: 'picker',
        context: imageContext,
        decision: {
            decision: {
                candidates: [],
                confidence: 'low',
                decisionUuid: 'decision-1',
                reasoning: 'Could not decide',
                suggestedAgentUuid: 'agent-1',
            },
            nextAction: 'show_picker',
        },
        optimisticContext: [
            {
                type: 'dashboard',
                dashboardUuid: 'dash-1',
                dashboardSlug: null,
                pinnedVersionUuid: null,
                displayName: 'Sales',
                runtimeOverrides: null,
            },
            ...imageSnapshot,
        ],
        prompt: 'Recreate this chart',
        toolHints: [],
    };
    const { result } = setup(LAUNCHER_AUTO_AGENT);

    expect(result.current.waiting).toEqual({
        prompt: 'Recreate this chart',
        images: imageSnapshot,
    });
});
