const FOCUS_KEY = 'focusSettingsSearch';

/** Router state for a link that should land in the settings search. */
export const SETTINGS_SEARCH_FOCUS_STATE = { [FOCUS_KEY]: true };

export const isSettingsSearchFocusRequested = (state: unknown): boolean =>
    typeof state === 'object' &&
    state !== null &&
    FOCUS_KEY in state &&
    state[FOCUS_KEY] === true;
