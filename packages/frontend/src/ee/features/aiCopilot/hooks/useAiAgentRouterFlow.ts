import {
    type AiAgentSummary,
    type AiPromptContext,
    type AiPromptContextInput,
    type AiRouterDecisionCandidate,
    type AiRouterRouteResponseResult,
} from '@lightdash/common';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useAiRouterCommit, useAiRouterRoute } from './useAiRouter';

type AiAgentRouterPhase =
    | { kind: 'idle' }
    | { kind: 'routing' }
    | { kind: 'creating' }
    | {
          kind: 'picker';
          context?: AiPromptContextInput;
          decision: AiRouterRouteResponseResult;
          optimisticContext?: AiPromptContext;
          createThreadForAgent?: CreateThreadForAgent;
          prompt: string;
          toolHints: string[];
      };

type AiAgentRouterAction =
    | { type: 'idle' }
    | { type: 'routing' }
    | { type: 'creating' }
    | {
          type: 'picker';
          context?: AiPromptContextInput;
          decision: AiRouterRouteResponseResult;
          optimisticContext?: AiPromptContext;
          createThreadForAgent?: CreateThreadForAgent;
          prompt: string;
          toolHints: string[];
      };

export type AiAgentRouterSubmitArgs = {
    message: string;
    toolHints: string[];
    context?: AiPromptContextInput;
    optimisticContext?: AiPromptContext;
    createThreadForAgent?: CreateThreadForAgent;
};

export type CreateThreadForAgent = (args: {
    agentUuid: string;
    context?: AiPromptContextInput;
    message: string;
    optimisticContext?: AiPromptContext;
    toolHints: string[];
}) => Promise<{ uuid: string }>;

type HeldSubmission = {
    resolve: () => void;
    reject: (reason: unknown) => void;
};

const PICK_ABANDONED = 'The agent pick was abandoned';

export type AiAgentRouterCandidate = AiRouterDecisionCandidate & {
    agent: AiAgentSummary | undefined;
    isRecommended: boolean;
};

const aiAgentRouterReducer = (
    phase: AiAgentRouterPhase,
    action: AiAgentRouterAction,
): AiAgentRouterPhase => {
    switch (action.type) {
        case 'idle':
            return { kind: 'idle' };
        case 'routing':
            return { kind: 'routing' };
        case 'creating':
            return { kind: 'creating' };
        case 'picker':
            return {
                kind: 'picker',
                context: action.context,
                decision: action.decision,
                optimisticContext: action.optimisticContext,
                createThreadForAgent: action.createThreadForAgent,
                prompt: action.prompt,
                toolHints: action.toolHints,
            };
        default:
            return phase;
    }
};

export const useAiAgentRouterFlow = ({
    agents,
    createThreadForAgent,
    onRouteError,
    projectUuid,
}: {
    agents: AiAgentSummary[];
    createThreadForAgent: CreateThreadForAgent;
    onRouteError?: (message: string) => void;
    projectUuid: string | undefined;
}) => {
    const [phase, dispatch] = useReducer(aiAgentRouterReducer, {
        kind: 'idle',
    });
    // The submitter waiting at the picker; leaving rejects it.
    const heldSubmissionRef = useRef<HeldSubmission | null>(null);
    const isUnmountedRef = useRef(false);
    useEffect(() => {
        isUnmountedRef.current = false;
        return () => {
            isUnmountedRef.current = true;
            heldSubmissionRef.current?.reject(new Error(PICK_ABANDONED));
            heldSubmissionRef.current = null;
        };
    }, []);
    const { mutateAsync: routePrompt } = useAiRouterRoute();
    const { mutate: commitDecisionMutate } = useAiRouterCommit();

    const agentsByUuid = useMemo(
        () => new Map(agents.map((candidate) => [candidate.uuid, candidate])),
        [agents],
    );

    const createAndCommitThread = useCallback(
        async ({
            agentUuid,
            context,
            decisionUuid,
            message,
            optimisticContext,
            createThreadForAgent: createThreadForAgentOverride,
            toolHints,
        }: AiAgentRouterSubmitArgs & {
            agentUuid: string;
            decisionUuid?: string;
        }) => {
            dispatch({ type: decisionUuid ? 'creating' : 'idle' });
            const thread = await (
                createThreadForAgentOverride ?? createThreadForAgent
            )({
                agentUuid,
                context,
                message,
                optimisticContext,
                toolHints,
            });

            if (decisionUuid) {
                commitDecisionMutate({
                    decisionUuid,
                    chosenAgentUuid: agentUuid,
                    threadUuid: thread.uuid,
                });
            }
        },
        [commitDecisionMutate, createThreadForAgent],
    );

    const submit = useCallback(
        async (args: AiAgentRouterSubmitArgs, untilCreated: boolean) => {
            if (!projectUuid) throw new Error('No project to send it in');

            dispatch({ type: 'routing' });
            let result: AiRouterRouteResponseResult | null;
            try {
                result = await routePrompt({
                    prompt: args.message,
                    projectUuid,
                    context: args.context,
                });
            } catch {
                result = null;
            }

            try {
                if (!result) {
                    onRouteError?.(args.message);
                    const fallbackAgent = agents[0];
                    if (!fallbackAgent)
                        throw new Error('No agent could take the message');
                    await createAndCommitThread({
                        ...args,
                        agentUuid: fallbackAgent.uuid,
                    });
                    return;
                }
                if (result.nextAction === 'create_thread') {
                    await createAndCommitThread({
                        ...args,
                        agentUuid: result.decision.suggestedAgentUuid,
                        decisionUuid: result.decision.decisionUuid,
                    });
                    return;
                }
            } catch (error) {
                dispatch({ type: 'idle' });
                throw error;
            }

            // Left while routing: nobody can pick.
            if (isUnmountedRef.current) throw new Error(PICK_ABANDONED);

            dispatch({
                type: 'picker',
                context: args.context,
                decision: result,
                optimisticContext: args.optimisticContext,
                createThreadForAgent: args.createThreadForAgent,
                prompt: args.message,
                toolHints: args.toolHints,
            });
            if (!untilCreated) return;
            await new Promise<void>((resolve, reject) => {
                heldSubmissionRef.current?.reject(new Error(PICK_ABANDONED));
                heldSubmissionRef.current = { resolve, reject };
            });
        },
        [agents, createAndCommitThread, onRouteError, projectUuid, routePrompt],
    );

    /** Settles once the router has answered; creation reports its own failure. */
    const handleSubmit = useCallback(
        (args: AiAgentRouterSubmitArgs) =>
            submit(args, false).catch(() => undefined),
        [submit],
    );

    /** Resolves once the conversation exists; rejects when it never will. */
    const submitUntilCreated = useCallback(
        (args: AiAgentRouterSubmitArgs) => submit(args, true),
        [submit],
    );

    const confirmPick = useCallback(
        (agentUuid: string) => {
            if (phase.kind !== 'picker') return;
            const held = heldSubmissionRef.current;
            heldSubmissionRef.current = null;
            createAndCommitThread({
                agentUuid,
                context: phase.context,
                decisionUuid: phase.decision.decision.decisionUuid,
                message: phase.prompt,
                optimisticContext: phase.optimisticContext,
                createThreadForAgent: phase.createThreadForAgent,
                toolHints: phase.toolHints,
            }).then(
                () => held?.resolve(),
                (error: unknown) => {
                    dispatch({ type: 'idle' });
                    held?.reject(error);
                },
            );
        },
        [createAndCommitThread, phase],
    );

    const sortedCandidates = useMemo<AiAgentRouterCandidate[]>(() => {
        if (phase.kind !== 'picker') return [];
        const { candidates, suggestedAgentUuid } = phase.decision.decision;
        return [...candidates]
            .sort((a, b) => {
                if (a.agentUuid === suggestedAgentUuid) return -1;
                if (b.agentUuid === suggestedAgentUuid) return 1;
                return 0;
            })
            .map((candidate) => ({
                ...candidate,
                agent: agentsByUuid.get(candidate.agentUuid),
                isRecommended: candidate.agentUuid === suggestedAgentUuid,
            }));
    }, [agentsByUuid, phase]);

    const isRouting = phase.kind === 'routing';
    const isCreating = phase.kind === 'creating';
    const isPickingAgent = phase.kind === 'picker';

    return {
        confirmPick,
        handleSubmit,
        isCreating,
        isLocked: phase.kind !== 'idle',
        isPickingAgent,
        isRouting,
        phase,
        sortedCandidates,
        submitUntilCreated,
    };
};
