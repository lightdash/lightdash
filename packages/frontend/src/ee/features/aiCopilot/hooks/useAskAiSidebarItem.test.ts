import { describe, expect, it } from 'vitest';
import { resolveAskAi } from './useAskAiSidebarItem';

const onAPage = {
    hasPageAskAiButton: false,
    canOpenPanel: true,
    isPanelOpen: false,
    isOnAskAiPage: false,
};

describe('resolveAskAi', () => {
    it('opens the panel on a click wherever the page can show it', () => {
        expect(resolveAskAi({ ...onAPage, trigger: 'click' })).toBe(
            'open-panel',
        );
    });

    it('closes the panel on a second click', () => {
        expect(
            resolveAskAi({ ...onAPage, trigger: 'click', isPanelOpen: true }),
        ).toBe('close-panel');
    });

    it('keeps the panel open on the shortcut, to type in it again', () => {
        expect(
            resolveAskAi({
                ...onAPage,
                trigger: 'shortcut',
                isPanelOpen: true,
            }),
        ).toBe('open-panel');
    });

    it('goes to the Ask AI page where the panel cannot be shown', () => {
        expect(
            resolveAskAi({ ...onAPage, trigger: 'click', canOpenPanel: false }),
        ).toBe('go-to-page');
        expect(
            resolveAskAi({
                ...onAPage,
                trigger: 'shortcut',
                canOpenPanel: false,
            }),
        ).toBe('go-to-page');
    });

    it('leaves the shortcut to a page that has its own Ask AI button', () => {
        expect(
            resolveAskAi({
                ...onAPage,
                trigger: 'shortcut',
                hasPageAskAiButton: true,
            }),
        ).toBe('leave-to-page-button');
    });

    it('still opens the panel on a click when the page has its own button', () => {
        expect(
            resolveAskAi({
                ...onAPage,
                trigger: 'click',
                hasPageAskAiButton: true,
            }),
        ).toBe('open-panel');
    });

    it('returns to the composer on the shortcut from the Ask AI page', () => {
        expect(
            resolveAskAi({
                ...onAPage,
                trigger: 'shortcut',
                canOpenPanel: false,
                isOnAskAiPage: true,
            }),
        ).toBe('focus-composer');
    });
});
