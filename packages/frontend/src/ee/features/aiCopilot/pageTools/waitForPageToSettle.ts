import { PAGE_TOOLS_IGNORE_ATTRIBUTE } from './pageSnapshot';

const QUIET_MS = 300;
const MAX_WAIT_MS = 4000;

// The chat keeps streaming while the page is read, so its own changes never count.
const isOnThePage = ({ target }: MutationRecord): boolean => {
    const el = target instanceof Element ? target : target.parentElement;
    return el !== null && !el.closest(`[${PAGE_TOOLS_IGNORE_ATTRIBUTE}]`);
};

/**
 * Resolves once the page has gone `QUIET_MS` without a change, or after
 * `MAX_WAIT_MS` on a page that never stops (a spinner, a live chart).
 */
export const waitForPageToSettle = (): Promise<void> =>
    new Promise((resolve) => {
        const state: {
            quietTimer: number;
            maxTimer: number;
            observer: MutationObserver | null;
        } = { quietTimer: 0, maxTimer: 0, observer: null };
        const finish = () => {
            state.observer?.disconnect();
            window.clearTimeout(state.quietTimer);
            window.clearTimeout(state.maxTimer);
            resolve();
        };
        state.observer = new MutationObserver((records) => {
            if (!records.some(isOnThePage)) return;
            window.clearTimeout(state.quietTimer);
            state.quietTimer = window.setTimeout(finish, QUIET_MS);
        });
        state.quietTimer = window.setTimeout(finish, QUIET_MS);
        state.maxTimer = window.setTimeout(finish, MAX_WAIT_MS);
        state.observer.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
        });
    });
