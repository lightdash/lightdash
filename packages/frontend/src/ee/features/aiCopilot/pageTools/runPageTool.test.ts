import { afterEach, describe, expect, it } from 'vitest';
import {
    runPageTool,
    type PageRefs,
    type PageToolEnvironment,
} from './runPageTool';

type Recorded = { navigations: string[]; confirmations: string[] };

const makeEnvironment = (
    agrees: boolean,
): { environment: PageToolEnvironment; recorded: Recorded } => {
    const recorded: Recorded = { navigations: [], confirmations: [] };
    const store: { refs: PageRefs } = { refs: new Map() };
    return {
        recorded,
        environment: {
            navigate: (path) => {
                recorded.navigations.push(path);
            },
            confirm: async (label) => {
                recorded.confirmations.push(label);
                return agrees;
            },
            settle: async () => {},
            getRefs: () => store.refs,
            setRefs: (refs) => {
                store.refs = refs;
            },
        },
    };
};

const mountButton = (label: string): { clicks: string[] } => {
    document.body.innerHTML = `<button>${label}</button>`;
    const clicks: string[] = [];
    document
        .querySelector('button')
        ?.addEventListener('click', () => clicks.push(label));
    return { clicks };
};

const click = { action: 'click', ref: 'e1', value: null };

afterEach(() => {
    document.body.innerHTML = '';
});

describe('runPageTool', () => {
    it('reads the page and then acts on a ref from that reading', async () => {
        const { clicks } = mountButton('Next tab');
        const { environment } = makeEnvironment(true);

        const read = await runPageTool(
            { toolName: 'readPage', toolArgs: {} },
            environment,
        );
        const acted = await runPageTool(
            { toolName: 'actOnPage', toolArgs: click },
            environment,
        );

        expect(read.page?.outline).toBe('- button "Next tab" [ref=e1]');
        expect(acted.status).toBe('success');
        expect(clicks).toEqual(['Next tab']);
    });

    it('asks the person before a click that deletes something', async () => {
        const { clicks } = mountButton('Delete dashboard');
        const { environment, recorded } = makeEnvironment(true);
        await runPageTool({ toolName: 'readPage', toolArgs: {} }, environment);

        await runPageTool(
            { toolName: 'actOnPage', toolArgs: click },
            environment,
        );

        expect(recorded.confirmations).toEqual(['Delete dashboard']);
        expect(clicks).toEqual(['Delete dashboard']);
    });

    it('does nothing when the person declines', async () => {
        const { clicks } = mountButton('Delete dashboard');
        const { environment } = makeEnvironment(false);
        await runPageTool({ toolName: 'readPage', toolArgs: {} }, environment);

        const result = await runPageTool(
            { toolName: 'actOnPage', toolArgs: click },
            environment,
        );

        expect(result.status).toBe('error');
        expect(result.error).toContain('declined');
        expect(clicks).toEqual([]);
    });

    it('does not ask before an ordinary click', async () => {
        mountButton('Next tab');
        const { environment, recorded } = makeEnvironment(true);
        await runPageTool({ toolName: 'readPage', toolArgs: {} }, environment);

        await runPageTool(
            { toolName: 'actOnPage', toolArgs: click },
            environment,
        );

        expect(recorded.confirmations).toEqual([]);
    });

    it('will not follow a link that leaves the app', async () => {
        document.body.innerHTML = `<a href="https://example.com/elsewhere">Docs</a>`;
        const { environment } = makeEnvironment(true);
        await runPageTool({ toolName: 'readPage', toolArgs: {} }, environment);

        const result = await runPageTool(
            { toolName: 'actOnPage', toolArgs: click },
            environment,
        );

        expect(result.status).toBe('error');
        expect(result.error).toContain('leaves the app');
    });

    it('takes the person to an app path', async () => {
        const { environment, recorded } = makeEnvironment(true);

        const result = await runPageTool(
            {
                toolName: 'navigateTo',
                toolArgs: { path: '/projects/p1/dashboards' },
            },
            environment,
        );

        expect(result.status).toBe('success');
        expect(recorded.navigations).toEqual(['/projects/p1/dashboards']);
    });

    it.each(['https://example.com', '//example.com', 'projects/p1'])(
        'refuses to navigate to %s',
        async (path) => {
            const { environment, recorded } = makeEnvironment(true);

            const result = await runPageTool(
                { toolName: 'navigateTo', toolArgs: { path } },
                environment,
            );

            expect(result.status).toBe('error');
            expect(recorded.navigations).toEqual([]);
        },
    );
});
