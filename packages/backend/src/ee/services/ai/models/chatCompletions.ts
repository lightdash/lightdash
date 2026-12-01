import { ProviderOptionsMap } from './types';

// Chat Completions has no reasoning summaries, and GPT-5.5+ models reject
// function tools there unless reasoning_effort is explicitly 'none'.
export const getReasoningProviderOptions = ({
    useChatCompletions,
    responsesEffort,
    includeSummary,
}: {
    useChatCompletions: boolean;
    responsesEffort: 'low' | 'medium';
    includeSummary: boolean;
}): Pick<
    ProviderOptionsMap['openai'],
    'reasoningEffort' | 'reasoningSummary'
> => ({
    reasoningEffort: useChatCompletions ? 'none' : responsesEffort,
    ...(includeSummary &&
        !useChatCompletions && {
            reasoningSummary: 'auto',
        }),
});
