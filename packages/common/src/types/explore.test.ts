import { describe, expect, it } from 'vitest';
import { relationIdentifierOf } from './explore';

describe('relationIdentifierOf', () => {
    it('keeps a relation, quoted or not, spaces inside quotes included', () => {
        for (const relation of [
            'jaffle.orders',
            '"postgres"."jaffle"."orders"',
            '`proj.dataset.orders`',
            'public."Order Items"',
        ]) {
            expect(relationIdentifierOf(relation)).toBe(relation);
        }
    });
    it('gives nothing for a query or no table', () => {
        for (const query of [
            '(select * from orders)',
            'select 1',
            'orders o',
            '"a" ) union select (',
            null,
            undefined,
            '',
        ]) {
            expect(relationIdentifierOf(query)).toBeUndefined();
        }
    });
});
