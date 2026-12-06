import { afterEach, describe, expect, it } from 'vitest';
import { focusFirstControl } from './focusFirstControl';

const containerWith = (html: string) => {
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    return container;
};

describe('focusFirstControl', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('focuses the first control', () => {
        const container = containerWith(
            '<input aria-label="Branch" /><button>Next</button>',
        );
        focusFirstControl(container);
        expect(document.activeElement).toBe(container.querySelector('input'));
    });

    it('focuses a select that opens its list only on a click', () => {
        const container = containerWith(
            '<input aria-label="Type" aria-haspopup="listbox" readonly />',
        );
        focusFirstControl(container);
        expect(document.activeElement).toBe(container.querySelector('input'));
    });

    it('does not move focus to a searchable select, which opens its list on focus', () => {
        const container = containerWith(
            '<input aria-label="Repository" aria-haspopup="listbox" /><button>Refresh</button>',
        );
        focusFirstControl(container);
        expect(document.activeElement).toBe(document.body);
    });
});
