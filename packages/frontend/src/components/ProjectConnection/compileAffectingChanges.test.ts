import { describe, expect, it } from 'vitest';
import {
    compileAffectingChanges,
    describeChanges,
} from './compileAffectingChanges';

describe('compileAffectingChanges', () => {
    it('ignores a new password or host', () => {
        expect(
            compileAffectingChanges(
                {
                    type: 'postgres',
                    host: 'a',
                    dbname: 'shop',
                    schema: 'jaffle',
                },
                {
                    type: 'postgres',
                    host: 'b',
                    password: 'new',
                    dbname: 'shop',
                    schema: 'jaffle',
                },
            ),
        ).toEqual([]);
    });

    it('names a changed database and schema', () => {
        expect(
            compileAffectingChanges(
                { type: 'postgres', dbname: 'shop', schema: 'jaffle' },
                { type: 'postgres', dbname: 'shop_v2', schema: 'jaffle_v2' },
            ),
        ).toEqual(['database', 'schema']);
    });

    it('treats empty and missing values as the same', () => {
        expect(
            compileAffectingChanges(
                { type: 'bigquery', project: 'p', dataset: undefined },
                { type: 'bigquery', project: 'p', dataset: ' ' },
            ),
        ).toEqual([]);
    });

    it('reports nothing without a saved connection', () => {
        expect(compileAffectingChanges(undefined, { schema: 'x' })).toEqual([]);
    });
});

describe('describeChanges', () => {
    it('joins the changed fields into a phrase', () => {
        expect(describeChanges(['schema'])).toBe('the schema');
        expect(describeChanges(['database', 'schema'])).toBe(
            'the database and schema',
        );
        expect(describeChanges(['account', 'database', 'schema'])).toBe(
            'the account, database and schema',
        );
    });
});
