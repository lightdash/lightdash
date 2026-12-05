import {
    type AiAgentSummary,
    type AiPromptContext,
    type AiPromptContextInput,
} from '@lightdash/common';
import { useCallback } from 'react';
import {
    useAiAgentRouterFlow,
    type AiAgentRouterCandidate,
} from '../../hooks/useAiAgentRouterFlow';
import {
    mergeAiPromptContextInput,
    mergeAiPromptContextItems,
} from '../ChatElements/contentMentions';
import {
    isLauncherAutoAgent,
    type LauncherSelectedAgent,
} from './launcherAgentSelection';

type SubmitArgs = {
    message: string;
    toolHints: string[];
    context?: AiPromptContextInput;
    optimisticContext?: AiPromptContext;
};

type CreateThreadForAgent = (args: {
    agentUuid: string;
    context?: AiPromptContextInput;
    message: string;
    optimisticContext?: AiPromptContext;
    toolHints: string[];
}) => Promise<{ uuid: string }>;

export type LauncherRouterCandidate = AiAgentRouterCandidate;

export const useAiAgentLauncherRouter = ({
    agent,
    agents,
    contextInput,
    createThreadForAgent,
    isCreatingThread,
    isPinnedContextReady,
    previewItems,
    projectUuid,
    untilCreated,
}: {
    agent: NonNullable<LauncherSelectedAgent>;
    agents: AiAgentSummary[];
    contextInput: AiPromptContextInput;
    createThreadForAgent: CreateThreadForAgent;
    isCreatingThread: boolean;
    isPinnedContextReady: boolean;
    previewItems: AiPromptContext;
    projectUuid: string;
    /** Submit settles when the conversation exists, not when the router answers. */
    untilCreated: boolean;
}) => {
    const {
        confirmPick,
        handleSubmit: submitUntilRouted,
        isLocked,
        isPickingAgent,
        isRouting,
        phase,
        sortedCandidates,
        submitUntilCreated,
    } = useAiAgentRouterFlow({ agents, createThreadForAgent, projectUuid });
    const submitToRouter = untilCreated
        ? submitUntilCreated
        : submitUntilRouted;

    const handleSubmit = useCallback(
        async ({
            message,
            toolHints,
            context,
            optimisticContext,
        }: SubmitArgs) => {
            if (!isPinnedContextReady)
                throw new Error('The page context is still loading');

            const mergedContext = mergeAiPromptContextInput(
                contextInput,
                context,
            );
            const mergedOptimisticContext = mergeAiPromptContextItems(
                previewItems,
                optimisticContext,
            );

            if (!isLauncherAutoAgent(agent)) {
                return createThreadForAgent({
                    agentUuid: agent.uuid,
                    message,
                    context: mergedContext,
                    optimisticContext: mergedOptimisticContext,
                    toolHints,
                });
            }

            return submitToRouter({
                message,
                context: mergedContext,
                optimisticContext: mergedOptimisticContext,
                toolHints,
            });
        },
        [
            agent,
            contextInput,
            createThreadForAgent,
            isPinnedContextReady,
            previewItems,
            submitToRouter,
        ],
    );

    return {
        confirmPick,
        handleSubmit,
        isLocked: isCreatingThread || isLocked,
        isPickingAgent,
        isRouting,
        // The message held back until the user picks an agent.
        waiting:
            phase.kind === 'picker'
                ? {
                      prompt: phase.prompt,
                      images: (phase.optimisticContext ?? []).filter(
                          (item) => item.type === 'thread_image',
                      ),
                  }
                : null,
        sortedCandidates,
    };
};
