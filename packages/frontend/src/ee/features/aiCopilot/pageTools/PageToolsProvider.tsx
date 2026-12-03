import { FeatureFlags, type PageToolBrowserResult } from '@lightdash/common';
import { useMemo, useRef, type FC, type PropsWithChildren } from 'react';
import { useNavigate } from 'react-router';
import { useServerFeatureFlag } from '../../../../hooks/useServerOrClientFeatureFlag';
import { PageToolsContext } from './PageToolsContext';
import {
    runPageTool,
    type PageToolCall,
    type PageToolEnvironment,
} from './runPageTool';
import { waitForPageToSettle } from './waitForPageToSettle';

/**
 * Lets the chats inside it carry out the agent's page tool calls in this
 * tab. Chats outside it are never offered the tools.
 */
export const PageToolsProvider: FC<PropsWithChildren> = ({ children }) => {
    const flag = useServerFeatureFlag(FeatureFlags.AiAgentPageTools);
    const isEnabled = flag.data?.enabled === true;
    const navigate = useNavigate();
    // One call at a time, so a reading never lands in the middle of a navigation.
    const queue = useRef<Promise<unknown>>(Promise.resolve());

    const environment = useMemo<PageToolEnvironment>(
        () => ({
            navigate: (path) => {
                void navigate(path);
            },
            settle: waitForPageToSettle,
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
        </PageToolsContext.Provider>
    );
};
