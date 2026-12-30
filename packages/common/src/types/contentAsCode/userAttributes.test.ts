import { describe, expect, it } from 'vitest';
import { parseUserAttributeAsCode } from './parsers';

const document = {
    version: 1,
    name: 'team_id',
    description: null,
    attributeDefaults: null,
    users: [],
    groups: [],
};
describe('parseUserAttributeAsCode', () => {
    it('normalizes email and value ordering', () => {
        expect(
            parseUserAttributeAsCode(
                {
                    ...document,
                    users: [
                        { email: 'JANE@example.com', values: ['b', 'a', 'a'] },
                    ],
                },
                'test.yml',
            ).users,
        ).toEqual([{ email: 'jane@example.com', values: ['a', 'b'] }]);
    });
    it('distinguishes omitted and empty service accounts and sorts slugs and values', () => {
        expect(parseUserAttributeAsCode(document, 'test.yml')).toStrictEqual(
            document,
        );
        expect(
            parseUserAttributeAsCode(
                { ...document, serviceAccounts: [] },
                'test.yml',
            ),
        ).toStrictEqual({ ...document, serviceAccounts: [] });
        expect(
            parseUserAttributeAsCode(
                {
                    ...document,
                    serviceAccounts: [
                        { slug: 'job', values: ['us', 'ca', 'ca'] },
                        { slug: 'ci', values: ['eu'] },
                    ],
                },
                'test.yml',
            ),
        ).toEqual({
            ...document,
            serviceAccounts: [
                { slug: 'ci', values: ['eu'] },
                { slug: 'job', values: ['ca', 'us'] },
            ],
        });
    });
    it('quotes a service account slug with surrounding whitespace', () => {
        expect(() =>
            parseUserAttributeAsCode(
                {
                    ...document,
                    serviceAccounts: [{ slug: 'ci ', values: ['a'] }],
                },
                'test.yml',
            ),
        ).toThrow('Invalid service account slug: "ci "');
    });
    it('rejects duplicate service account slugs', () => {
        const assignment = { slug: 'ci', values: ['eu'] };
        expect(() =>
            parseUserAttributeAsCode(
                { ...document, serviceAccounts: [assignment, assignment] },
                'test.yml',
            ),
        ).toThrow('Duplicate service account slug: ci');
    });
    it.each([
        { serviceAccounts: null },
        { serviceAccounts: [{ slug: ' ', values: ['a'] }] },
        { serviceAccounts: [{ slug: 'ci', values: ['a'], extra: true }] },
        { version: 2 },
        { users: undefined },
        { groups: {} },
        { attributeDefaults: 'a' },
        { description: 123 },
        { users: [{ email: 'jane@example.com', values: [1] }] },
        {
            groups: [
                { name: 'Team A', values: ['a'] },
                { name: 'Team A', values: ['b'] },
            ],
        },
        { unexpected: true },
        { users: [{ email: 'jane@example.com', values: ['a'], value: 'b' }] },
    ])('rejects malformed or conflicting input %j', (override) => {
        expect(() =>
            parseUserAttributeAsCode({ ...document, ...override }, 'test.yml'),
        ).toThrow();
    });
});
