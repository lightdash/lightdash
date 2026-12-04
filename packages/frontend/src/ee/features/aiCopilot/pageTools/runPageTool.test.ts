import { afterEach, describe, expect, it } from 'vitest';
import { registerDashboardFiltersHandler } from './dashboardFiltersHandler';
import { runPageTool, type PageToolEnvironment } from './runPageTool';

const makeEnvironment = (): {
    environment: PageToolEnvironment;
    navigations: string[];
} => {
    const navigations: string[] = [];
    return {
        navigations,
        environment: {
            navigate: (path) => {
                navigations.push(path);
                window.history.pushState(null, '', path);
            },
            settle: async () => {},
        },
    };
};

afterEach(() => {
    document.body.innerHTML = '';
    window.history.pushState(null, '', '/');
});

describe('runPageTool', () => {
    it('reads what the page shows', async () => {
        document.body.innerHTML = '<main><h1>Saved charts</h1></main>';
        const { environment } = makeEnvironment();

        const read = await runPageTool(
            { toolName: 'readPage', toolArgs: {} },
            environment,
        );

        expect(read.status).toBe('success');
        expect(read.page?.outline).toContain('heading "Saved charts"');
    });

    it('takes the user to an app page without reading it', async () => {
        document.body.innerHTML = '<main><h1>Saved charts</h1></main>';
        const { environment, navigations } = makeEnvironment();

        const moved = await runPageTool(
            {
                toolName: 'navigateTo',
                toolArgs: { path: '/projects/p1/saved' },
            },
            environment,
        );

        expect(navigations).toEqual(['/projects/p1/saved']);
        expect(moved.status).toBe('success');
        expect(moved.page?.path).toBe('/projects/p1/saved');
        expect(moved.page?.outline).toBeNull();
    });

    it.each(['https://example.com', '//example.com', 'projects/p1'])(
        'refuses to leave the app for %s',
        async (path) => {
            const { environment, navigations } = makeEnvironment();

            const moved = await runPageTool(
                { toolName: 'navigateTo', toolArgs: { path } },
                environment,
            );

            expect(moved.status).toBe('error');
            expect(navigations).toEqual([]);
        },
    );

    const filterCall = {
        toolName: 'setDashboardFilters' as const,
        toolArgs: {
            filters: [
                {
                    fieldId: 'orders_status',
                    operator: 'equals',
                    values: ['completed'],
                    settings: null,
                },
            ],
        },
    };

    it('hands view filters to the dashboard that is open', async () => {
        const received: unknown[] = [];
        const withdraw = registerDashboardFiltersHandler({
            describe: () => 'unused',
            apply: (args) => {
                received.push(args);
                return { ok: true, summary: 'Filters now in effect' };
            },
        });
        const { environment } = makeEnvironment();

        const result = await runPageTool(filterCall, environment);
        withdraw();

        expect(received).toEqual([filterCall.toolArgs]);
        expect(result.status).toBe('success');
        expect(result.page?.outline).toBe('Filters now in effect');
    });

    it('says no dashboard is open once the dashboard is gone', async () => {
        const withdraw = registerDashboardFiltersHandler({
            describe: () => 'unused',
            apply: () => ({ ok: true, summary: 'unused' }),
        });
        withdraw();
        const { environment } = makeEnvironment();

        const result = await runPageTool(filterCall, environment);

        expect(result.status).toBe('error');
        expect(result.error).toContain('does not have a dashboard open');
    });

    it('keeps a long refusal short enough for the server to accept', async () => {
        const withdraw = registerDashboardFiltersHandler({
            describe: () => 'unused',
            apply: () => ({ ok: false, error: 'x'.repeat(5000) }),
        });
        const { environment } = makeEnvironment();

        const result = await runPageTool(filterCall, environment);
        withdraw();

        expect(result.error).toHaveLength(2000);
    });

    it('passes on why the dashboard refused the filters', async () => {
        const withdraw = registerDashboardFiltersHandler({
            describe: () => 'unused',
            apply: () => ({ ok: false, error: 'The filter is locked.' }),
        });
        const { environment } = makeEnvironment();

        const result = await runPageTool(filterCall, environment);
        withdraw();

        expect(result).toMatchObject({
            status: 'error',
            error: 'The filter is locked.',
        });
    });

    it("tells the agent a dashboard's filters when it lands on or reads one", async () => {
        document.body.innerHTML = '<main><h1>Healthcare Stats</h1></main>';
        const withdraw = registerDashboardFiltersHandler({
            describe: () => 'Filters this dashboard has:\n- Visit month',
            apply: () => ({ ok: true, summary: 'unused' }),
        });
        const { environment } = makeEnvironment();

        const moved = await runPageTool(
            { toolName: 'navigateTo', toolArgs: { path: '/projects/p1/d' } },
            environment,
        );
        const read = await runPageTool(
            { toolName: 'readPage', toolArgs: {} },
            environment,
        );
        withdraw();

        expect(moved.page?.outline).toBe(
            'Filters this dashboard has:\n- Visit month',
        );
        expect(read.page?.outline).toContain('heading "Healthcare Stats"');
        expect(read.page?.outline).toContain('- Visit month');
    });
});
