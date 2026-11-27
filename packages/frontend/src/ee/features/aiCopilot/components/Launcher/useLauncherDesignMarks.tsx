import { type AiPromptContextInput } from '@lightdash/common';
import { useCallback, useMemo, type ReactNode } from 'react';
import { DesignModeTour } from '../../../capture/onboarding';
import { mergeAiPromptContextInput } from '../ChatElements/contentMentions';
import { DesignMarkChips } from './DesignMarkChips';
import { useLauncherDesignBridge } from './launcherDesignBridge';

type Prompt = { message: string; context?: AiPromptContextInput };

/**
 * Design Mode as the launcher's input sees it: the switch for its menu, the
 * marks waiting as chips, and how a prompt picks them up on its way out.
 */
export const useLauncherDesignMarks = (): {
    designMode: { on: boolean; onToggle: () => void } | null;
    chips: ReactNode;
    /** The first-run tour, where the page has Design Mode. */
    tour: ReactNode;
    /** Marks are waiting: the draft is kept until they have gone out with it. */
    hasMarks: boolean;
    placeholder: string | null;
    /** Adds the waiting marks to a prompt; rejects when they cannot be sent. */
    withMarks: <T extends Prompt>(prompt: T) => Promise<T>;
} => {
    const bridge = useLauncherDesignBridge();
    const hasMarks = (bridge?.marks.length ?? 0) > 0;

    const designMode = useMemo(
        () =>
            bridge
                ? { on: bridge.on, onToggle: () => bridge.setOn(!bridge.on) }
                : null,
        [bridge],
    );

    const withMarks = useCallback(
        async <T extends Prompt>(prompt: T): Promise<T> => {
            if (!bridge || bridge.marks.length === 0) return prompt;
            const taken = await bridge.take(prompt.message);
            return taken
                ? {
                      ...prompt,
                      message: taken.prompt,
                      context: mergeAiPromptContextInput(
                          taken.context,
                          prompt.context,
                      ),
                  }
                : prompt;
        },
        [bridge],
    );

    const marksPlaceholder = hasMarks ? 'Ask about what you marked' : null;
    return {
        designMode,
        tour: bridge ? (
            <DesignModeTour
                surface="panel"
                onTurnOn={() => bridge.setOn(true)}
            />
        ) : null,
        hasMarks,
        chips:
            bridge && hasMarks ? (
                <DesignMarkChips
                    marks={bridge.marks}
                    onRemove={bridge.removeMark}
                    onHighlight={bridge.highlight}
                />
            ) : null,
        placeholder:
            marksPlaceholder ??
            (bridge?.on ? 'Hold Option and click or draw on the page' : null),
        withMarks,
    };
};
