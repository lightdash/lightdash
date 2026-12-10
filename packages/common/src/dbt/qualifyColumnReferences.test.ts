import { qualifyColumnReferences } from './qualifyColumnReferences';

const columns = new Set([
    'amount',
    'customer_id',
    'status',
    'date',
    'month',
    'payload',
    'tags',
]);
const qualify = (expr: string) => qualifyColumnReferences(expr, columns);

describe('qualifyColumnReferences', () => {
    it('prefixes known columns in a conditional expr', () => {
        expect(qualify('CASE WHEN amount > 0 THEN customer_id END')).toBe(
            'CASE WHEN ${TABLE}.amount > 0 THEN ${TABLE}.customer_id END',
        );
    });

    it('matches unquoted names case-insensitively and keeps their spelling', () => {
        expect(qualify('Amount * 2')).toBe('${TABLE}.Amount * 2');
    });

    it('leaves words that are not known columns', () => {
        expect(qualify('coalesce(discount, amount)')).toBe(
            'coalesce(discount, ${TABLE}.amount)',
        );
    });

    it.each([
        ["status = 'amount'", "${TABLE}.status = 'amount'"],
        ["status = 'it''s amount'", "${TABLE}.status = 'it''s amount'"],
        ['amount -- status\n+ 1', '${TABLE}.amount -- status\n+ 1'],
        ['amount /* status */ + 1', '${TABLE}.amount /* status */ + 1'],
    ])('never touches strings or comments: %s', (expr, expected) => {
        expect(qualify(expr)).toBe(expected);
    });

    it.each([
        ['o.amount + 1'],
        ['${TABLE}.amount + 1'],
        ['${orders.amount} + 1'],
        ['"amount" + 1'],
    ])('leaves references that are already qualified or quoted: %s', (expr) => {
        expect(qualify(expr)).toBe(expr);
    });

    it('prefixes backtick identifiers', () => {
        expect(qualify('`amount` + 1')).toBe('${TABLE}.`amount` + 1');
    });

    it.each([
        ['status(1)', 'a function call'],
        ['CAST(1 AS date)', 'a cast type'],
        ['1::date', 'a cast type'],
        ["date '2026-01-01'", 'a typed literal'],
        ['EXTRACT(date FROM created)', 'a date part'],
        ['DATE_TRUNC(created, month)', 'a date part'],
        ['payload.amount', 'a struct field'],
        ['raw:amount', 'a variant path'],
        ['f(amount => 1)', 'a named argument'],
        ['1e5 + 0x1F', 'a number'],
    ])('does not prefix %s (%s)', (expr) => {
        expect(qualify(expr)).toBe(expr);
    });

    it('prefixes a column cast or compared next to those forms', () => {
        expect(qualify('amount::int + CAST(status AS text) > date')).toBe(
            '${TABLE}.amount::int + CAST(${TABLE}.status AS text) > ${TABLE}.date',
        );
        expect(qualify("payload -> 'amount'")).toBe(
            "${TABLE}.payload -> 'amount'",
        );
    });

    it.each([
        ['(SELECT max(amount) FROM other)', 'a subquery'],
        ['transform(tags, amount -> amount + 1)', 'a lambda'],
        ["status = 'a\\' OR amount > 0", 'a backslash in a string'],
        ["status = 'open", 'an unclosed string'],
        ['amount /* open', 'an unclosed comment'],
        ['$$amount$$ || status', 'a dollar-quoted string'],
        ["'''amount''' || status", 'a triple-quoted string'],
        ['amount # status', 'a hash'],
        [
            "amount > 0 // don't\n AND 'status is paid' // isn't\n",
            'a double-slash comment',
        ],
        ['{{ amount }}', 'template residue'],
    ])('returns the expr unchanged for %s (%s)', (expr) => {
        expect(qualify(expr)).toBe(expr);
    });

    it('returns the expr unchanged when no columns are known', () => {
        expect(qualifyColumnReferences('amount + 1', new Set())).toBe(
            'amount + 1',
        );
    });

    it('reads a long expr in one pass', () => {
        const expr = `${'('.repeat(50_000)}amount${" + 'x'".repeat(50_000)}`;
        const startedAt = Date.now();
        expect(qualify(expr)).toContain('${TABLE}.amount');
        expect(Date.now() - startedAt).toBeLessThan(2_000);
    });
});
