import { FeatureFlags, type PageToolBrowserResult } from '@lightdash/common';
import { type ModalRootProps } from '@mantine/core';
import {
    useCallback,
    useMemo,
    useRef,
    useState,
    type FC,
    type PropsWithChildren,
} from 'react';
import { useNavigate } from 'react-router';
import MantineModal from '../../../../components/common/MantineModal';
import { useServerFeatureFlag } from '../../../../hooks/useServerOrClientFeatureFlag';
import { PAGE_TOOLS_IGNORE_ATTRIBUTE } from './pageSnapshot';
import { PageToolsContext } from './PageToolsContext';
import {
    runPageTool,
    type PageRefs,
    type PageToolCall,
    type PageToolEnvironment,
} from './runPageTool';
import { waitForPageToSettle } from './waitForPageToSettle';

// The agent must never read or click its own confirmation.
const HIDDEN_FROM_PAGE_TOOLS: Partial<ModalRootProps> &
    Record<`data-${string}`, string> = { [PAGE_TOOLS_IGNORE_ATTRIBUTE]: '' };

type PendingConfirmation = {
    label: string;
    resolve: (agreed: boolean) => void;
};

/**
 * Lets the chats inside it carry out the agent's page tool calls in this
 * tab. Chats outside it are never offered the tools.
 */
export const PageToolsProvider: FC<PropsWithChildren> = ({ children }) => {
    const flag = useServerFeatureFlag(FeatureFlags.AiAgentPageTools);
    const isEnabled = flag.data?.enabled === true;
    const navigate = useNavigate();
    const refs = useRef<PageRefs>(new Map());
    // One call at a time: a call that waits for the person holds back the ones after it.
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const [pending, setPending] = useState<PendingConfirmation | null>(null);

    const answer = useCallback(
        (agreed: boolean) => {
            pending?.resolve(agreed);
            setPending(null);
        },
        [pending],
    );

    const environment = useMemo<PageToolEnvironment>(
        () => ({
            navigate: (path) => {
                void navigate(path);
            },
            confirm: (label) =>
                new Promise<boolean>((resolve) => {
                    setPending({ label, resolve });
                }),
            settle: waitForPageToSettle,
            getRefs: () => refs.current,
            setRefs: (next) => {
                refs.current = next;
            },
        }),
        [navigate],
    );

    const runner = useMemo(
        () =>
            isEnabled
                ? (call: PageToolCall): Promise<PageToolBrowserResult> => {
                      const result = queue.current.then(() =>
                          runPageTool(call, environment),
                      );
                      queue.current = result;
                      return result;
                  }
                : null,
        [isEnabled, environment],
    );

    return (
        <PageToolsContext.Provider value={runner}>
            {children}
            <MantineModal
                opened={pending !== null}
                onClose={() => answer(false)}
                title="Let Ask AI do this?"
                description={`Ask AI wants to click "${pending?.label ?? ''}" on this page.`}
                onConfirm={() => answer(true)}
                confirmLabel="Allow"
                cancelLabel="Don't allow"
                modalRootProps={HIDDEN_FROM_PAGE_TOOLS}
            />
        </PageToolsContext.Provider>
    );
};
