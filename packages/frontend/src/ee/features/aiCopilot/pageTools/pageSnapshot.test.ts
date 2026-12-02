import { afterEach, describe, expect, it } from 'vitest';
import { performPageAction } from './pageActions';
import { buildPageSnapshot, PAGE_TOOLS_IGNORE_ATTRIBUTE } from './pageSnapshot';

const mount = (html: string): HTMLElement => {
    document.body.innerHTML = html;
    return document.body;
};

afterEach(() => {
    document.body.innerHTML = '';
});

describe('buildPageSnapshot', () => {
    it('gives a ref to everything that can be acted on, and to nothing else', () => {
        const snapshot = buildPageSnapshot(
            mount(`
                <main>
                    <h1>Sales overview</h1>
                    <p>Revenue is up.</p>
                    <button aria-label="Add filter"></button>
                    <a href="/spaces">Spaces</a>
                </main>
            `),
        );

        expect(snapshot.text).toBe(
            [
                '- main',
                '  - heading "Sales overview" [level=1]',
                '  - text: Revenue is up.',
                '  - button "Add filter" [ref=e1]',
                '  - link "Spaces" [ref=e2]',
            ].join('\n'),
        );
        expect(Array.from(snapshot.refs.keys())).toEqual(['e1', 'e2']);
    });

    it('names a field by its label and shows what it holds', () => {
        const snapshot = buildPageSnapshot(
            mount(`
                <label for="name">Dashboard name</label>
                <input id="name" value="Q3 review" />
                <input type="checkbox" aria-label="Pin to homepage" checked />
            `),
        );

        expect(snapshot.text).toContain(
            'textbox "Dashboard name" [ref=e1] [value="Q3 review"]',
        );
        expect(snapshot.text).toContain(
            'checkbox "Pin to homepage" [ref=e2] [checked]',
        );
    });

    it('never shows what a password field holds', () => {
        const snapshot = buildPageSnapshot(
            mount(
                `<input type="password" aria-label="Password" value="hunter2" />`,
            ),
        );

        expect(snapshot.text).not.toContain('hunter2');
    });

    it('leaves out hidden content and anything marked as off limits', () => {
        const snapshot = buildPageSnapshot(
            mount(`
                <button>Visible</button>
                <button style="display: none">Hidden by style</button>
                <div aria-hidden="true"><button>Hidden from assistive tech</button></div>
                <div ${PAGE_TOOLS_IGNORE_ATTRIBUTE}><button>The assistant itself</button></div>
            `),
        );

        expect(snapshot.text).toBe('- button "Visible" [ref=e1]');
    });

    it('keeps a table cell open when it holds something to act on', () => {
        const snapshot = buildPageSnapshot(
            mount(`
                <table>
                    <tr><td>Orders</td><td><button>Open</button></td></tr>
                </table>
            `),
        );

        expect(snapshot.text).toBe(
            [
                '- table',
                '  - row',
                '    - cell "Orders"',
                '    - cell',
                '      - button "Open" [ref=e1]',
            ].join('\n'),
        );
    });
});

describe('performPageAction', () => {
    it('clicks the element a ref points at', () => {
        const root = mount(`<button>Apply</button>`);
        const clicks: string[] = [];
        root.querySelector('button')?.addEventListener('click', () =>
            clicks.push('apply'),
        );
        const { refs } = buildPageSnapshot(root);

        const outcome = performPageAction(
            { action: 'click', ref: 'e1', value: null },
            refs,
        );

        expect(outcome.ok).toBe(true);
        expect(clicks).toEqual(['apply']);
    });

    it('fills a field so that listeners see the new value', () => {
        const root = mount(`<input aria-label="Search" />`);
        const seen: string[] = [];
        const input = root.querySelector('input');
        input?.addEventListener('input', () => seen.push(input.value));
        const { refs } = buildPageSnapshot(root);

        performPageAction({ action: 'fill', ref: 'e1', value: 'orders' }, refs);

        expect(seen).toEqual(['orders']);
    });

    it('refuses to fill a password field', () => {
        const root = mount(`<input type="password" aria-label="Password" />`);
        const { refs } = buildPageSnapshot(root);

        const outcome = performPageAction(
            { action: 'fill', ref: 'e1', value: 'secret' },
            refs,
        );

        expect(outcome.ok).toBe(false);
        expect(root.querySelector('input')?.value).toBe('');
    });

    it('asks for a fresh read when the element has gone', () => {
        const root = mount(`<button>Apply</button>`);
        const { refs } = buildPageSnapshot(root);
        root.innerHTML = '';

        const outcome = performPageAction(
            { action: 'click', ref: 'e1', value: null },
            refs,
        );

        expect(outcome).toEqual({
            ok: false,
            error: 'Ref e1 is no longer on the page. Use the refs of the outline below.',
        });
    });

    it('does not act on a disabled element', () => {
        const root = mount(`<button disabled>Apply</button>`);
        const { refs } = buildPageSnapshot(root);

        const outcome = performPageAction(
            { action: 'click', ref: 'e1', value: null },
            refs,
        );

        expect(outcome.ok).toBe(false);
    });
});
