import { useEffect, useEffectEvent } from 'react';

const COMPOSER_FOCUS_EVENT = 'lightdash:ai-composer-focus';

/** Asks the composer on screen to take the cursor; false when there is none. */
export const requestAiComposerFocus = (): boolean =>
    !window.dispatchEvent(
        new CustomEvent(COMPOSER_FOCUS_EVENT, { cancelable: true }),
    );

export const useAiComposerFocusRequests = (focus: () => void) => {
    const onRequest = useEffectEvent((event: Event) => {
        // Cancelling tells the asker that a composer answered.
        event.preventDefault();
        focus();
    });
    useEffect(() => {
        window.addEventListener(COMPOSER_FOCUS_EVENT, onRequest);
        return () =>
            window.removeEventListener(COMPOSER_FOCUS_EVENT, onRequest);
    }, []);
};
