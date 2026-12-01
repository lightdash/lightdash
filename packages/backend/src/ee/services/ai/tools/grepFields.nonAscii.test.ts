import {
    DimensionType,
    FieldType,
    SupportedDbtAdapter,
    toolGrepFieldsOutputSchema,
    type Explore,
} from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import type { FindExploresFn } from '../types/aiAgentDependencies';
import { getGrepFields } from './grepFields';
import {
    buildExploreIndex,
    buildFieldIndex,
    compileMatcher,
    toSearchable,
} from './grepFieldsIndex';

vi.mock('@sentry/node', () => ({
    captureException: vi.fn(),
    addBreadcrumb: vi.fn(),
    getActiveSpan: vi.fn(),
}));

vi.mock('../../../../logging/logger', () => ({
    __esModule: true,
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

type FieldSpec = { name: string; label: string; description?: string };

const makeExplore = (over: {
    name: string;
    label: string;
    fields: FieldSpec[];
}): Explore => ({
    targetDatabase: SupportedDbtAdapter.POSTGRES,
    name: over.name,
    label: over.label,
    tags: [],
    spotlight: { visibility: 'show', categories: [] },
    baseTable: over.name,
    joinedTables: [],
    tables: {
        [over.name]: {
            name: over.name,
            label: over.label,
            database: 'test_db',
            schema: 'public',
            sqlTable: over.name,
            sqlWhere: undefined,
            uncompiledSqlWhere: undefined,
            description: undefined,
            dimensions: Object.fromEntries(
                over.fields.map((f) => [
                    f.name,
                    {
                        fieldType: FieldType.DIMENSION,
                        type: DimensionType.STRING,
                        name: f.name,
                        label: f.label,
                        table: over.name,
                        tableLabel: over.label,
                        sql: `\${TABLE}.${f.name}`,
                        hidden: false,
                        source: undefined,
                        compiledSql: `${over.name}.${f.name}`,
                        tablesReferences: [over.name],
                        description: f.description,
                    },
                ]),
            ),
            metrics: {},
            lineageGraph: {},
        },
    },
});

const matchesText = (pattern: string, text: string): boolean =>
    compileMatcher(pattern)(toSearchable(text));

describe('compileMatcher with Japanese patterns', () => {
    it('finds a Japanese term inside Japanese text', () => {
        expect(matchesText('売上', '月次の売上高')).toBe(true);
        expect(matchesText('売上', '顧客の解約率')).toBe(false);
    });

    it('finds a short Japanese term that sits next to Latin letters or digits', () => {
        expect(matchesText('売上', '売上KPI')).toBe(true);
        expect(matchesText('売上', '2024売上')).toBe(true);
    });

    it('requires every term of a mixed Japanese and English pattern', () => {
        expect(matchesText('売上 revenue', '売上 (net revenue)')).toBe(true);
        expect(matchesText('売上 revenue', 'net revenue')).toBe(false);
        expect(matchesText('売上 revenue', '売上高')).toBe(false);
    });

    it('treats | and the full-width ｜ as alternatives', () => {
        expect(matchesText('売上|利益', '営業利益')).toBe(true);
        expect(matchesText('売上｜利益', '営業利益')).toBe(true);
        expect(matchesText('売上|利益', '顧客数')).toBe(false);
    });

    it('ignores punctuation wrapped around a Japanese term', () => {
        expect(matchesText('(売上)', '売上高')).toBe(true);
        expect(matchesText('「売上」.*', '売上高')).toBe(true);
    });

    it('matches nothing when a pattern is only punctuation', () => {
        expect(matchesText('・・・', '売上・利益')).toBe(false);
        expect(matchesText('()', 'orders')).toBe(false);
    });

    it('matches full-width and half-width forms of the same text', () => {
        expect(matchesText('ＫＰＩ', 'kpi dashboard')).toBe(true);
        expect(matchesText('kpi', 'ＫＰＩ売上')).toBe(true);
        expect(matchesText('ｳﾘｱｹﾞ', 'ウリアゲ合計')).toBe(true);
        expect(matchesText('ウリアゲ', 'ｳﾘｱｹﾞ合計')).toBe(true);
    });

    it('separates terms on the ideographic space', () => {
        expect(matchesText('売上　顧客', '顧客別の売上')).toBe(true);
        expect(matchesText('売上　顧客', '売上高')).toBe(false);
    });
});

describe('compileMatcher with other non-English scripts', () => {
    it('finds Chinese, Korean and Thai terms', () => {
        expect(matchesText('收入', '总收入')).toBe(true);
        expect(matchesText('매출', '월별 매출을 보여줍니다')).toBe(true);
        expect(matchesText('ยอดขาย', 'ยอดขายรายเดือน')).toBe(true);
    });

    it('finds Cyrillic and Greek terms regardless of case', () => {
        expect(matchesText('выручка', 'Выручка за месяц')).toBe(true);
        expect(matchesText('ВЫРУЧКА', 'выручка за месяц')).toBe(true);
        expect(matchesText('έσοδα', 'Μηνιαία Έσοδα')).toBe(true);
        expect(matchesText('выручка', 'расходы за месяц')).toBe(false);
    });

    it('keeps the vowel signs of scripts that write them as marks', () => {
        expect(matchesText('हिंदी', 'हिंदी नाम')).toBe(true);
        expect(matchesText('हिंदी', 'हद')).toBe(false);
    });

    it('searches for the accented word, not the word with accents removed', () => {
        expect(matchesText('größe', 'Größe des Auftrags')).toBe(true);
        expect(matchesText('größe', 'gre')).toBe(false);
        expect(matchesText('umsätze', 'Umsätze pro Monat')).toBe(true);
        expect(matchesText('café', 'caf')).toBe(false);
        expect(matchesText('café', 'Café orders')).toBe(true);
    });

    it('matches an accent typed as a separate combining mark', () => {
        expect(matchesText('café', 'café orders')).toBe(true);
        expect(matchesText('café', 'café orders')).toBe(true);
    });

    it('still requires a whole word for a short accented term', () => {
        expect(matchesText('tür', 'die tür ist offen')).toBe(true);
        expect(matchesText('tür', 'türkei umsatz')).toBe(false);
        expect(matchesText('año', 'ventas por año')).toBe(true);
        expect(matchesText('año', 'baños vendidos')).toBe(false);
    });
});

// The filter this change replaced. English-only patterns must compile to the
// same matcher as before, so results for existing customers do not move.
const compileAsciiOnlyMatcher = (
    pattern: string,
): ((haystack: string) => boolean) => {
    const isTokenChar = (char: string): boolean =>
        (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9');
    const hasWholeToken = (haystack: string, term: string): boolean =>
        Array.from(haystack).some((_, at) => {
            if (!haystack.startsWith(term, at)) return false;
            const before = at > 0 ? haystack[at - 1] : '';
            const after = haystack[at + term.length] ?? '';
            return (
                (before === '' || !isTokenChar(before)) &&
                (after === '' || !isTokenChar(after))
            );
        });
    const alternatives = pattern
        .toLowerCase()
        .split('|')
        .map((alt) =>
            alt
                .split(/\s+|\.\*|\.\+|[.*+?]/)
                .map((term) => term.replace(/[^a-z0-9_]+/g, ''))
                .filter(Boolean),
        )
        .filter((terms) => terms.length > 0);
    return (haystack) =>
        alternatives.some((terms) =>
            terms.every((term) =>
                term.length <= 3
                    ? hasWholeToken(haystack, term)
                    : haystack.includes(term),
            ),
        );
};

const ASCII_PATTERNS = [
    'led',
    'id',
    'revenue',
    'revenue|sales',
    'order.*status',
    'order.+status',
    'total revenue',
    'Total_Revenue',
    '^revenue$',
    '(net|gross) revenue',
    'customer[_ ]id',
    'arr|mrr|nrr',
    'is_active',
    'created at',
    'p95',
    'count\\(orders\\)',
    'first-order date',
    "customer's name",
    '',
    '   ',
    '|',
    '.*',
    'a',
];

const ASCII_HAYSTACKS = [
    'orders_total_revenue\ntotal revenue',
    'events_sales_led_flag\nsales led flag',
    'canceled date of the subscription',
    'customers_customer_id\ncustomer id',
    'orders_status\nstatus\nstatus field of the order table',
    'subscriptions_arr\narr\nannual recurring revenue',
    'payments_is_active\nis active',
    'latency_p95\np95 latency in ms',
    'orders_first_order_date\nfirst-order date',
    "customers_name\ncustomer's name",
    'net revenue (after refunds), gross revenue',
    'paid',
    '',
];

// Deterministic generator, so a failure is reproducible.
const makeRandom = (seed: number) => {
    let state = seed;
    return (): number => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
};

const randomAscii = (random: () => number, length: number): string =>
    Array.from({ length }, () =>
        String.fromCharCode(32 + Math.floor(random() * 95)),
    ).join('');

describe('compileMatcher keeps English-only behaviour unchanged', () => {
    it('gives the same answer as the previous matcher for common agent patterns', () => {
        const differences = ASCII_PATTERNS.flatMap((pattern) =>
            ASCII_HAYSTACKS.filter(
                (haystack) =>
                    compileMatcher(pattern)(toSearchable(haystack)) !==
                    compileAsciiOnlyMatcher(pattern)(haystack.toLowerCase()),
            ).map((haystack) => ({ pattern, haystack })),
        );
        expect(differences).toEqual([]);
    });

    it('gives the same answer as the previous matcher for random printable ASCII', () => {
        const random = makeRandom(20261201);
        const cases = Array.from({ length: 5000 }, () => ({
            pattern: randomAscii(random, 1 + Math.floor(random() * 12)),
            haystack: randomAscii(random, Math.floor(random() * 60)),
        }));
        const differences = cases.filter(
            ({ pattern, haystack }) =>
                compileMatcher(pattern)(toSearchable(haystack)) !==
                compileAsciiOnlyMatcher(pattern)(haystack.toLowerCase()),
        );
        expect(differences).toEqual([]);
    });

    it('gives the same answer when the random pattern is drawn from the haystack', () => {
        const random = makeRandom(7);
        const cases = Array.from({ length: 5000 }, () => {
            const haystack = randomAscii(
                random,
                20 + Math.floor(random() * 40),
            );
            const start = Math.floor(random() * 15);
            const pattern = haystack.slice(
                start,
                start + 1 + Math.floor(random() * 6),
            );
            return { pattern, haystack };
        });
        const differences = cases.filter(
            ({ pattern, haystack }) =>
                compileMatcher(pattern)(toSearchable(haystack)) !==
                compileAsciiOnlyMatcher(pattern)(haystack.toLowerCase()),
        );
        expect(differences).toEqual([]);
    });

    it('leaves English text in the index exactly as it was', () => {
        const explore = makeExplore({
            name: 'orders',
            label: 'Orders',
            fields: [
                {
                    name: 'total_revenue',
                    label: 'Total Revenue',
                    description: 'Net of refunds (USD).',
                },
            ],
        });
        const [entry] = buildFieldIndex([explore]);
        expect(entry.nameHaystack).toBe('orders_total_revenue\ntotal revenue');
        expect(entry.descHaystack).toBe('net of refunds (usd).');
        expect(buildExploreIndex([explore])[0].haystack).toBe('orders\norders');
    });
});

const japaneseExplore = makeExplore({
    name: 'orders',
    label: '注文',
    fields: [
        { name: 'amount', label: '売上金額', description: '税込の売上合計' },
        { name: 'customer_name', label: '顧客名' },
        { name: 'category', label: 'ＫＰＩ区分' },
        { name: 'status', label: 'Status', description: 'Order status' },
    ],
});

const germanExplore = makeExplore({
    name: 'bestellungen',
    label: 'Bestellungen',
    fields: [
        { name: 'groesse', label: 'Größe' },
        { name: 'umsatz', label: 'Umsätze' },
    ],
});

const emptyFts = vi.fn(async () => ({
    exploreSearchResults: [],
    topMatchingFields: [],
})) as unknown as FindExploresFn;

const grep = async (patterns: string[], explores: Explore[]) => {
    const tool = getGrepFields({
        availableExplores: explores,
        findExplores: emptyFts,
        verifiedFieldUsage: new Map(),
    });
    if (!tool.execute) throw new Error('tool has no execute');
    const output = await tool.execute(
        { patterns, exploreName: null },
        { messages: [], toolCallId: 'call', context: {} },
    );
    return toolGrepFieldsOutputSchema.parse(output);
};

const matchedFieldIds = (
    output: Awaited<ReturnType<typeof grep>>,
    pattern: string,
): string[] => {
    const { structuredContent } = output;
    if (!('patterns' in structuredContent)) return [];
    return (
        structuredContent.patterns
            .find((entry) => entry.pattern === pattern)
            ?.resultsByExplore.flatMap((group) =>
                group.fields.map((field) => field.fieldId),
            ) ?? []
    );
};

describe('grepFields tool with non-English catalogs', () => {
    it('returns the fields whose label or description contains a Japanese pattern', async () => {
        const output = await grep(['売上'], [japaneseExplore]);
        expect(matchedFieldIds(output, '売上')).toEqual(['orders_amount']);
        expect(output.result).toContain('/売上/ — 1 match:');
        expect(output.result).toContain('売上金額');
        expect(output.result).toContain('税込の売上合計');
    });

    it('answers each pattern of a mixed-language batch on its own', async () => {
        const output = await grep(['顧客', 'status'], [japaneseExplore]);
        expect(matchedFieldIds(output, '顧客')).toEqual([
            'orders_customer_name',
        ]);
        expect(matchedFieldIds(output, 'status')).toEqual(['orders_status']);
    });

    it('finds a full-width label from a half-width pattern', async () => {
        const output = await grep(['kpi'], [japaneseExplore]);
        expect(matchedFieldIds(output, 'kpi')).toEqual(['orders_category']);
        expect(output.result).toContain('ＫＰＩ区分');
    });

    it('points at an explore whose label matches a Japanese pattern', async () => {
        const output = await grep(['注文'], [japaneseExplore]);
        expect(output.result).toContain('orders (注文)');
    });

    it('reports no matches for a Japanese pattern that is not in the catalog', async () => {
        const output = await grep(['在庫'], [japaneseExplore]);
        expect(matchedFieldIds(output, '在庫')).toEqual([]);
        expect(output.result).toContain('/在庫/ — no matches.');
    });

    it('returns only the field with the accented word', async () => {
        const output = await grep(['größe', 'umsätze'], [germanExplore]);
        expect(matchedFieldIds(output, 'größe')).toEqual([
            'bestellungen_groesse',
        ]);
        expect(matchedFieldIds(output, 'umsätze')).toEqual([
            'bestellungen_umsatz',
        ]);
    });
});
