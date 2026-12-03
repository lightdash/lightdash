import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    getFavoriteShortcut,
    SIDEBAR_ITEM_SHORTCUTS,
    toSidebarHotkeyItem,
} from './sidebarShortcuts';

const pressOn = (target: HTMLElement, run: () => void) => {
    const [, handler] = toSidebarHotkeyItem(
        SIDEBAR_ITEM_SHORTCUTS.dashboards,
        run,
    );
    const event = new KeyboardEvent('keydown', {
        code: 'KeyD',
        altKey: true,
        cancelable: true,
    });
    Object.defineProperty(event, 'target', { value: target });
    handler(event);
    return event;
};

describe('sidebar shortcuts', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    it('gives every destination a key of its own', () => {
        const keys = Object.values(SIDEBAR_ITEM_SHORTCUTS).map(
            ({ modifier, code }) => `${modifier}+${code}`,
        );
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('numbers the first nine favorites and leaves the rest without a key', () => {
        expect(getFavoriteShortcut(0)?.key).toBe('1');
        expect(getFavoriteShortcut(8)?.key).toBe('9');
        expect(getFavoriteShortcut(9)).toBeNull();
    });

    it('runs from the page and replaces what the key would do', () => {
        const run = vi.fn();
        const event = pressOn(document.body, run);
        expect(run).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
    });

    it('lets the key type its character in the SQL editor', () => {
        const editor = document.createElement('div');
        editor.className = 'monaco-editor';
        const input = editor.appendChild(document.createElement('div'));
        document.body.appendChild(editor);

        const run = vi.fn();
        const event = pressOn(input, run);
        expect(run).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it('does nothing behind an open modal', () => {
        const modal = document.createElement('div');
        modal.setAttribute('aria-modal', 'true');
        document.body.appendChild(modal);

        const run = vi.fn();
        pressOn(document.body, run);
        expect(run).not.toHaveBeenCalled();
    });
});
