import { Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { Z_INDEX_FLOATING } from '../../components/common/Page/constants';
import { trackOutsideProvider } from '../../providers/Tracking/trackOutsideProvider';
import { EventName } from '../../types/Events';
import { type DemoGatedAction } from './constants';
import { DemoBookCallPrompt } from './DemoBookCallPrompt';

const MODAL_ID = 'demo-book-call';

/**
 * Opens the book-a-call prompt in place of an action the demo can't carry
 * out. It's app-level (Mantine's modals manager), so it outlives the menu or
 * popover the action was clicked in. Without an action it names no feature.
 * Repeat opens share one id, so one close dismisses them all.
 */
export const openDemoBookCallPrompt = (action: DemoGatedAction | null) => {
    const close = () => modals.close(MODAL_ID);
    trackOutsideProvider({
        name: EventName.DEMO_ACTION_REFUSED,
        properties: { action, path: window.location.pathname },
    });
    modals.open({
        modalId: MODAL_ID,
        title: (
            <Text fw={600} size="md">
                Try this with your own data
            </Text>
        ),
        size: 'md',
        // Above the navbar and any popover the action was clicked in
        zIndex: Z_INDEX_FLOATING,
        children: <DemoBookCallPrompt action={action} onClose={close} />,
    });
};
