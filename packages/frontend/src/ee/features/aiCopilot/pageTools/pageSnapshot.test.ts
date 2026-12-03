import { afterEach, describe, expect, it } from 'vitest';
import {
    buildPageOutline,
    buildPageSummary,
    PAGE_TOOLS_IGNORE_ATTRIBUTE,
} from './pageSnapshot';

const mount = (html: string): HTMLElement => {
    document.body.innerHTML = html;
    return document.body;
};

const rows = (count: number): string =>
    Array.from(
        { length: count },
        (_, index) => `<tr><td>Chart ${index + 1}</td></tr>`,
    ).join('');

afterEach(() => {
    document.body.innerHTML = '';
});

describe('buildPageOutline', () => {
    it('lists the content and controls of the page by role and name', () => {
        const outline = buildPageOutline(
            mount(`
                <main>
                    <h1>Sales overview</h1>
                    <p>Revenue is up.</p>
                    <button aria-label="Add filter"></button>
                    <a href="/spaces">Spaces</a>
                </main>
            `),
        );

        expect(outline).toBe(
            [
                '- main',
                '  - heading "Sales overview" [level=1]',
                '  - Revenue is up.',
                '  - button "Add filter"',
                '  - link "Spaces"',
            ].join('\n'),
        );
    });

    it('leaves out the sidebar and header of the app', () => {
        const outline = buildPageOutline(
            mount(`
                <nav><a href="/home">Home</a></nav>
                <header><button>Search</button></header>
                <main><h1>Saved charts</h1></main>
            `),
        );

        expect(outline).toContain('heading "Saved charts"');
        expect(outline).not.toContain('Home');
        expect(outline).not.toContain('Search');
    });

    it('includes a dialog that is open over the page', () => {
        const outline = buildPageOutline(
            mount(`
                <main><h1>Saved charts</h1></main>
                <div role="dialog" aria-label="Create chart">
                    <button>Cancel</button>
                </div>
            `),
        );

        expect(outline).toContain('dialog "Create chart"');
        expect(outline).toContain('button "Cancel"');
    });

    it('shows the first rows of a long table and counts the rest', () => {
        const outline = buildPageOutline(
            mount(`<main><table>${rows(40)}</table></main>`),
        );

        expect(outline).toContain('Chart 5');
        expect(outline).not.toContain('Chart 6');
        expect(outline).toContain('(35 more row items)');
    });

    it('lists every control, however many the page has', () => {
        const buttons = Array.from(
            { length: 20 },
            (_, index) => `<button>Filter ${index + 1}</button>`,
        ).join('');
        const outline = buildPageOutline(mount(`<main>${buttons}</main>`));

        expect(outline).toContain('button "Filter 20"');
        expect(outline).not.toContain('more button items');
    });

    it('keeps a short table whole', () => {
        const outline = buildPageOutline(
            mount(`<main><table>${rows(6)}</table></main>`),
        );

        expect(outline).toContain('Chart 6');
        expect(outline).not.toContain('more row items');
    });

    it('names a field by its label and shows what it holds', () => {
        const outline = buildPageOutline(
            mount(`
                <label for="name">Dashboard name</label>
                <input id="name" value="Q3 review" />
                <input type="checkbox" aria-label="Pin to homepage" checked />
            `),
        );

        expect(outline).toContain(
            'textbox "Dashboard name" [value="Q3 review"]',
        );
        expect(outline).toContain('checkbox "Pin to homepage" [checked]');
    });

    it('never shows what a password field holds', () => {
        const outline = buildPageOutline(
            mount(
                `<input type="password" aria-label="Password" value="hunter2" />`,
            ),
        );

        expect(outline).toContain('textbox "Password"');
        expect(outline).not.toContain('hunter2');
    });

    it('skips what the user cannot see and what is marked as off limits', () => {
        const outline = buildPageOutline(
            mount(`
                <main>
                    <button hidden>Hidden</button>
                    <button style="display: none">Invisible</button>
                    <div ${PAGE_TOOLS_IGNORE_ATTRIBUTE}><button>Chat</button></div>
                    <button>Visible</button>
                </main>
            `),
        );

        expect(outline).toContain('button "Visible"');
        expect(outline).not.toContain('Hidden');
        expect(outline).not.toContain('Invisible');
        expect(outline).not.toContain('Chat');
    });

    it('says so when a long page is cut short', () => {
        const paragraphs = Array.from(
            { length: 400 },
            (_, index) =>
                `<h2>Section ${index} with a reasonably long title</h2>`,
        ).join('');
        const outline = buildPageOutline(mount(`<main>${paragraphs}</main>`));

        expect(outline.length).toBeLessThan(6100);
        expect(outline).toContain('(more not shown: the page is long)');
    });
});

describe('buildPageSummary', () => {
    it('gives the page at a glance: headings, tabs and table sizes', () => {
        const summary = buildPageSummary(
            mount(`
                <nav><a href="/home">Home</a></nav>
                <main>
                    <h1>Jaffle dashboard</h1>
                    <div role="tablist">
                        <button role="tab" aria-selected="true">Overview</button>
                        <button role="tab">Orders</button>
                    </div>
                    <p>Revenue is up.</p>
                    <table aria-label="Orders">${rows(12)}</table>
                    <h5>Fine print</h5>
                </main>
            `),
            1500,
        );

        expect(summary).toBe(
            [
                '- heading "Jaffle dashboard"',
                '- tab "Overview" [selected]',
                '- tab "Orders"',
                '- table "Orders" (12 rows)',
            ].join('\n'),
        );
    });

    it('has nothing to say about a page without structure', () => {
        expect(
            buildPageSummary(mount('<main><p>Hello</p></main>'), 1500),
        ).toBeNull();
    });

    it('stays within the length it is given', () => {
        const headings = Array.from(
            { length: 100 },
            (_, index) => `<h2>Section number ${index}</h2>`,
        ).join('');

        expect(
            buildPageSummary(mount(`<main>${headings}</main>`), 300)?.length,
        ).toBeLessThanOrEqual(300);
    });
});
