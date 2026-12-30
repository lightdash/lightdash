import { describe, expect, it } from 'vitest';
import {
    parseCustomRoleAsCode,
    parseGroupAsCode,
    parseSpaceServiceAccounts,
    parseUserAsCode,
} from './parsers';

describe('content-as-code parsers', () => {
    it('parses compatible organization documents without a contentType', () => {
        expect(
            parseCustomRoleAsCode(
                {
                    version: 1,
                    name: 'Analyst',
                    description: null,
                    level: 'organization',
                    scopes: ['view:Project'],
                },
                'analyst.yml',
            ),
        ).toMatchObject({ name: 'Analyst' });
        expect(
            parseGroupAsCode(
                { version: 1, name: 'Finance', members: [] },
                'finance.yml',
            ),
        ).toMatchObject({ name: 'Finance' });
        expect(
            parseUserAsCode(
                {
                    version: 1,
                    email: 'user@example.com',
                    disabled: false,
                    role: { type: 'custom', name: 'Analyst' },
                },
                'user.yml',
            ),
        ).toMatchObject({ email: 'user@example.com' });
    });

    it('parses additional custom roles on users and rejects system roles there', () => {
        expect(
            parseUserAsCode(
                {
                    version: 1,
                    email: 'user@example.com',
                    disabled: false,
                    role: { type: 'system', name: 'viewer' },
                    additionalRoles: [
                        { type: 'custom', name: 'Roadmap viewer' },
                    ],
                },
                'user.yml',
            ),
        ).toMatchObject({
            additionalRoles: [{ type: 'custom', name: 'Roadmap viewer' }],
        });
        expect(() =>
            parseUserAsCode(
                {
                    version: 1,
                    email: 'user@example.com',
                    disabled: false,
                    role: { type: 'system', name: 'viewer' },
                    additionalRoles: [{ type: 'system', name: 'admin' }],
                },
                'user.yml',
            ),
        ).toThrow('additionalRoles may only contain custom roles');
    });

    it.each([
        {},
        { firstName: 'José' },
        { lastName: 'Müller' },
        { firstName: '', lastName: '' },
        { firstName: 'José', lastName: 'Müller' },
    ])('preserves optional user name fields: %j', (names) => {
        const document = {
            version: 1,
            email: 'user@example.com',
            disabled: false,
            role: { type: 'system', name: 'viewer' },
            ...names,
        };
        expect(parseUserAsCode(document, 'user.yml')).toStrictEqual(document);
    });

    it('trims supplied user names', () => {
        expect(
            parseUserAsCode(
                {
                    version: 1,
                    email: 'user@example.com',
                    disabled: false,
                    role: { type: 'system', name: 'viewer' },
                    firstName: '  José  ',
                    lastName: '   ',
                },
                'user.yml',
            ),
        ).toMatchObject({ firstName: 'José', lastName: '' });
    });

    it.each(['firstName', 'lastName'] as const)(
        'rejects invalid %s values before upload',
        (field) => {
            for (const value of [null, 1, {}, [], '<b>Alex</b>']) {
                expect(() =>
                    parseUserAsCode(
                        {
                            version: 1,
                            email: 'user@example.com',
                            disabled: false,
                            role: { type: 'system', name: 'viewer' },
                            [field]: value,
                        },
                        'user.yml',
                    ),
                ).toThrow(`user.yml": ${field} must be a string`);
            }
        },
    );

    it('retains explicit group service accounts and rejects duplicate slugs', () => {
        const parse = (serviceAccounts: string[]) =>
            parseGroupAsCode(
                { version: 1, name: 'Finance', members: [], serviceAccounts },
                'finance.yml',
            );
        expect(parse([]).serviceAccounts).toEqual([]);
        expect(parse(['ci']).serviceAccounts).toEqual(['ci']);
        expect(() => parse([' ci'])).toThrow(
            'Invalid service account slug: " ci"',
        );
        expect(() => parse(['ci', 'ci'])).toThrow(
            'Duplicate service account slug: ci',
        );
    });

    it('rejects unsupported versions with the source filename', () => {
        expect(() =>
            parseGroupAsCode(
                { version: 2, name: 'Finance', members: [] },
                'finance.yml',
            ),
        ).toThrow('finance.yml');
    });
});

describe('parseSpaceServiceAccounts', () => {
    const parse = (input: unknown) =>
        parseSpaceServiceAccounts(input, 'finance.space.yml');
    const grant = { slug: 'ci', role: 'editor' };
    it('distinguishes omitted, empty and sorted grants', () => {
        expect(parse(undefined)).toStrictEqual({});
        expect(parse([])).toStrictEqual({ serviceAccounts: [] });
        const other = { ...grant, slug: 'daily' };
        expect(parse([other, grant])).toEqual({
            serviceAccounts: [grant, other],
        });
    });
    it.each([
        {
            input: [grant, grant],
            error: 'Duplicate service account slug "ci" in space file "finance.space.yml"',
        },
        {
            input: [{ ...grant, slug: 'ci ' }],
            error: 'Invalid service account slug "ci " in space file "finance.space.yml"',
        },
        {
            input: [{ role: 'editor' }],
            error: 'expected a non-empty service account slug',
        },
        {
            input: [{ ...grant, role: 'owner' }],
            error: 'Invalid space file "finance.space.yml": service account "ci" has invalid role "owner". Expected viewer, editor, or admin',
        },
        {
            input: [{ ...grant, other: true }],
            error: 'Unknown service account fields',
        },
        { input: null, error: 'serviceAccounts must be an array' },
        {
            input: ['ci'],
            error: 'Invalid space file "finance.space.yml": each serviceAccounts entry must be an object with slug and role',
        },
    ])('rejects $input', ({ input, error }) => {
        expect(() => parse(input)).toThrow(error);
    });
});
