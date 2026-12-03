import { type ApiErrorDetail } from '@lightdash/common';
import { openDemoBookCallPrompt } from './openDemoBookCallPrompt';

/** What the backend's demo-mode write guard answers for a refused write. */
export const DEMO_REFUSAL_MESSAGE = 'Action not available in demo';

// Set by AppProvider from health; read at toast time so toasts don't subscribe
let isDemoModeActive = false;

export const setDemoModeActive = (active: boolean) => {
    isDemoModeActive = active;
};

/** True when the backend refused the request because this is the demo. */
const isDemoRefusal = (apiError: ApiErrorDetail | undefined): boolean =>
    apiError?.statusCode === 401 && apiError.message === DEMO_REFUSAL_MESSAGE;

/**
 * In demo mode, shows the book-a-call prompt for a refused write and returns
 * true so the caller skips its error toast. Otherwise does nothing.
 */
export const promptInsteadOfDemoRefusalToast = (
    apiError: ApiErrorDetail | undefined,
): boolean => {
    if (!isDemoModeActive || !isDemoRefusal(apiError)) return false;
    openDemoBookCallPrompt(null);
    return true;
};
