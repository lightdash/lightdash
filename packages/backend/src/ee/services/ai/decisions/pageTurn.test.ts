import { FilterOperator, type DashboardFilterRule } from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { AiDecisionClient, type DecisionAnswers } from './AiDecisionClient';
import {
    decidePageTurn,
    describeMonth,
    extractMonthCandidates,
    getPageDestinations,
    getPageMonthFilters,
    interpretPageTurn,
    type PageTurnContext,
} from './pageTurn';

const choice = (value: string, confidence = 0.99) => ({
    type: 'choice' as const,
    choice: value,
    confidence,
    probabilities: { [value]: confidence },
});

const rule = (
    fieldId: string,
    overrides: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id: fieldId,
    label: undefined,
    operator: FilterOperator.EQUALS,
    target: { fieldId, tableName: 'orders' },
    values: ['2026-02-01'],
    ...overrides,
});

const context: PageTurnContext = {
    page: {
        path: '/projects/p1/dashboards/d1/view',
        title: 'Jaffle dashboard',
    },
    destinations: getPageDestinations('p1'),
    monthFilters: getPageMonthFilters([
        rule('orders_order_date_month', { label: 'Order month' }),
    ]),
};

const interpret = (
    answers: DecisionAnswers,
    prompt: string,
    overrides: Partial<PageTurnContext> = {},
) =>
    interpretPageTurn({
        answers,
        context: { ...context, ...overrides },
        months: extractMonthCandidates(prompt),
        currentYear: 2027,
    });

describe('extractMonthCandidates', () => {
    it('finds a month and the year written beside it', () => {
        expect(extractMonthCandidates('show March 2025 instead')).toEqual([
            { key: 'month_0', text: 'March 2025', month: 3, year: 2025 },
        ]);
    });

    it('reads short month names and leaves the year open', () => {
        expect(extractMonthCandidates('filter this to feb')).toEqual([
            { key: 'month_0', text: 'feb', month: 2, year: null },
        ]);
    });

    it('does not find a month inside another word', () => {
        expect(extractMonthCandidates('take me to the marching page')).toEqual(
            [],
        );
    });
});

describe('getPageMonthFilters', () => {
    it('offers a month filter set to one month', () => {
        expect(context.monthFilters).toEqual([
            {
                key: 'filter_0',
                fieldId: 'orders_order_date_month',
                label: 'Order month',
                current: '2026-02-01',
            },
        ]);
    });

    it('leaves out filters the editor locked, ranges and other fields', () => {
        expect(
            getPageMonthFilters([
                rule('orders_order_date_month', {
                    lockedTabUuids: ['tab-1'],
                }),
                rule('orders_order_date_month', {
                    operator: FilterOperator.IN_BETWEEN,
                    values: ['2026-01-01', '2026-03-01'],
                }),
                rule('orders_status', { values: ['completed'] }),
            ]),
        ).toEqual([]);
    });
});

describe('interpretPageTurn', () => {
    it('takes the user to the page they asked for', () => {
        expect(
            interpret(
                {
                    kind: choice('navigate'),
                    destination: choice('charts'),
                },
                'take me to the charts list',
            ),
        ).toEqual({
            type: 'navigate',
            destination: {
                key: 'charts',
                label: 'Saved charts list',
                path: '/projects/p1/saved',
            },
        });
    });

    it('leaves it to the agent when the page asked for is the one already open', () => {
        expect(
            interpret(
                { kind: choice('navigate'), destination: choice('charts') },
                'open the charts list',
                { page: { path: '/projects/p1/saved?x=1', title: 'Charts' } },
            ),
        ).toEqual({ type: 'unresolved', reason: 'already-there' });
    });

    it('leaves it to the agent when Jev is not sure which page is meant', () => {
        expect(
            interpret(
                {
                    kind: choice('navigate'),
                    destination: choice('charts', 0.7),
                },
                'take me to the charts',
            ),
        ).toEqual({ type: 'unresolved', reason: 'no-destination' });
    });

    it('leaves a question to the agent', () => {
        expect(
            interpret(
                { kind: choice('other'), destination: choice('users') },
                'where do I manage users?',
            ),
        ).toEqual({ type: 'unresolved', reason: 'not-a-page-turn' });
    });

    it('points the dashboard at the named month, in the year it is showing', () => {
        expect(
            interpret(
                {
                    kind: choice('filter'),
                    filterField: choice('filter_0'),
                    month: choice('month_0'),
                },
                'filter this to March instead',
            ),
        ).toEqual({
            type: 'filter',
            label: 'Order month',
            month: '2026-03-01',
            filter: {
                fieldId: 'orders_order_date_month',
                operator: FilterOperator.EQUALS,
                values: ['2026-03-01'],
                settings: null,
            },
        });
    });

    it('uses the year the user wrote', () => {
        const resolution = interpret(
            {
                kind: choice('filter'),
                filterField: choice('filter_0'),
                month: choice('month_0'),
            },
            'show March 2025',
        );
        expect(resolution).toMatchObject({ month: '2025-03-01' });
    });

    it('uses this year for a month filter that has no value yet', () => {
        const resolution = interpret(
            {
                kind: choice('filter'),
                filterField: choice('filter_0'),
                month: choice('month_0'),
            },
            'show March',
            {
                monthFilters: getPageMonthFilters([
                    rule('orders_order_date_month', { values: [] }),
                ]),
            },
        );
        expect(resolution).toMatchObject({ month: '2027-03-01' });
    });

    it('leaves it to the agent when the dashboard already shows that month', () => {
        expect(
            interpret(
                {
                    kind: choice('filter'),
                    filterField: choice('filter_0'),
                    month: choice('month_0'),
                },
                'show February',
            ),
        ).toEqual({ type: 'unresolved', reason: 'already-shown' });
    });
});

describe('decidePageTurn', () => {
    const decide = (
        answers: DecisionAnswers | null,
        prompt: string,
        overrides: Partial<PageTurnContext> = {},
    ) => {
        const bodies: Array<{ questions: Record<string, unknown> }> = [];
        const request = vi
            .fn<typeof fetch>()
            .mockImplementation(async (_, init) => {
                bodies.push(JSON.parse(init?.body as string));
                return answers
                    ? Response.json({ model: 'test', answers })
                    : new Response('down', { status: 500 });
            });
        return decidePageTurn({
            decisions: new AiDecisionClient(
                { apiKey: 'test', model: 'test', timeoutMs: 100 },
                request,
            ),
            prompt,
            conversation: [],
            context: { ...context, ...overrides },
            currentYear: 2027,
        }).then((result) => ({ ...result, bodies }));
    };

    it('asks about months only when the prompt names one and the dashboard can show it', async () => {
        const { bodies: withMonth } = await decide(
            { kind: choice('other'), destination: choice('none') },
            'filter this to March',
        );
        const { bodies: withoutMonth } = await decide(
            { kind: choice('other'), destination: choice('none') },
            'take me to the charts list',
        );
        const { bodies: withoutFilter } = await decide(
            { kind: choice('other'), destination: choice('none') },
            'filter this to March',
            { monthFilters: [] },
        );

        expect(withMonth[0].questions).toHaveProperty('month');
        expect(withoutMonth[0].questions).not.toHaveProperty('month');
        expect(withoutFilter[0].questions).not.toHaveProperty('month');
    });

    it('leaves the turn to the agent when Jev does not answer', async () => {
        const { resolution } = await decide(null, 'take me to the charts list');

        expect(resolution).toEqual({
            type: 'unresolved',
            reason: 'decision-unavailable',
        });
    });
});

describe('describeMonth', () => {
    it('names the month in words', () => {
        expect(describeMonth('2026-03-01')).toBe('March 2026');
    });
});
