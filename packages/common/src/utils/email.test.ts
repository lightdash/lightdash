/* eslint-disable no-useless-escape */
import {
    getEmailDomain,
    isPersonalEmail,
    isPublicEmailProviderDomain,
    isValidEmailDomain,
    validateOrganizationEmailDomains,
} from './email';

describe('getEmailDomain', () => {
    it('should return the correct domain for a valid email', () => {
        expect(getEmailDomain('user@example.com')).toBe('example.com');
        expect(getEmailDomain('another.user@sub.domain.co.uk')).toBe(
            'sub.domain.co.uk',
        );
    });

    it('should convert the domain to lowercase', () => {
        expect(getEmailDomain('user@EXAMPLE.COM')).toBe('example.com');
        expect(getEmailDomain('user@Example.Com')).toBe('example.com');
    });

    it('should throw an error for emails containing whitespace', () => {
        expect(() => getEmailDomain('user @example.com')).toThrow(
            'Invalid email, contains whitespace',
        );
        expect(() => getEmailDomain(' user@example.com')).toThrow(
            'Invalid email, contains whitespace',
        );
        expect(() => getEmailDomain('user@example.com ')).toThrow(
            'Invalid email, contains whitespace',
        );
    });

    it('should throw an error for emails without exactly one @ symbol', () => {
        expect(() => getEmailDomain('userexample.com')).toThrow(
            'Invalid email',
        );
        expect(() => getEmailDomain('user@example@com')).toThrow(
            'Invalid email',
        );
    });

    it('should handle email addresses with special characters in the local part', () => {
        expect(getEmailDomain('user+tag@example.com')).toBe('example.com');
        expect(getEmailDomain('user.name@example.com')).toBe('example.com');
        expect(getEmailDomain('user-name@example.com')).toBe('example.com');
    });

    it('should correctly handle email addresses with multiple @ symbols', () => {
        expect(() => getEmailDomain('user@domain.com@example.com')).toThrow(
            'Invalid email',
        );
        expect(() => getEmailDomain('"user@domain.com"@example.com')).toThrow(
            'Invalid email',
        );
        expect(() => getEmailDomain('"@domain.com@"@example.com')).toThrow(
            'Invalid email',
        );
    });

    it('should not be fooled by attempts to manipulate the domain extraction', () => {
        expect(() =>
            getEmailDomain('user@malicious.com@legitimate.org'),
        ).toThrow('Invalid email');
        expect(() =>
            getEmailDomain('"@organization.com@"@attacker.com'),
        ).toThrow('Invalid email');
        expect(() =>
            getEmailDomain('user+@company.com@personal.email'),
        ).toThrow('Invalid email');
    });

    it('should throw an error for invalid email constructions', () => {
        expect(() => getEmailDomain('user@@domain.com')).toThrow(
            'Invalid email',
        );
        expect(() => getEmailDomain('@domain.com@')).toThrow('Invalid email');
        expect(() => getEmailDomain('user@')).toThrow('Invalid email');
    });

    it('should handle complex but valid email addresses', () => {
        // Unusual email without extra @
        expect(
            getEmailDomain(
                '"very.(),:;<>[]".VERY."very\\"very".unusual"@strange.example.com',
            ),
        ).toBe('strange.example.com');
        // Unusual email with extra @
        expect(() =>
            getEmailDomain(
                '"very.(),:;<>[]".VERY."very@\\"very".unusual"@strange.example.com',
            ),
        ).toThrow('Invalid email');
        expect(getEmailDomain("!#$%&'*+-/=?^_`{}|~@example.org")).toBe(
            'example.org',
        );
    });
});

describe('isValidEmailDomain', () => {
    it.each(['x.ai', 'x.com', 't.co'])('accepts %s', (domain) => {
        expect(isValidEmailDomain(domain)).toEqual([domain]);
    });

    it.each(['x', 'x.c', '.com', 'x.12', 'x.ai/path', 'x.ai@example.com'])(
        'rejects %s',
        (value) => {
            expect(isValidEmailDomain(value)).toBeNull();
        },
    );
});

describe('isPublicEmailProviderDomain', () => {
    it('flags public providers (including former SSO-only entries)', () => {
        expect(isPublicEmailProviderDomain('gmail.com')).toBe(true);
        expect(isPublicEmailProviderDomain('outlook.com')).toBe(true);
        expect(isPublicEmailProviderDomain('icloud.com')).toBe(true);
        // Consolidated from OrganizationSsoService.DISALLOWED_DOMAINS
        expect(isPublicEmailProviderDomain('google.com')).toBe(true);
        expect(isPublicEmailProviderDomain('microsoft.com')).toBe(true);
        expect(isPublicEmailProviderDomain('onmicrosoft.com')).toBe(true);
        expect(isPublicEmailProviderDomain('sfr.fr')).toBe(true);
    });

    it('flags providers from the maintained list that the old hand-list missed', () => {
        expect(isPublicEmailProviderDomain('proton.me')).toBe(true);
        expect(isPublicEmailProviderDomain('protonmail.com')).toBe(true);
        expect(isPublicEmailProviderDomain('gmx.com')).toBe(true);
        expect(isPublicEmailProviderDomain('zoho.com')).toBe(true);
        expect(isPublicEmailProviderDomain('qq.com')).toBe(true);
        expect(isPublicEmailProviderDomain('163.com')).toBe(true);
        expect(isPublicEmailProviderDomain('yandex.com')).toBe(true);
        expect(isPublicEmailProviderDomain('fastmail.com')).toBe(true);
    });

    it('is case-insensitive and trims', () => {
        expect(isPublicEmailProviderDomain('GMAIL.COM')).toBe(true);
        expect(isPublicEmailProviderDomain('  Gmail.com ')).toBe(true);
        expect(isPublicEmailProviderDomain('  Proton.ME ')).toBe(true);
    });

    it('does not flag corporate domains', () => {
        expect(isPublicEmailProviderDomain('acme.com')).toBe(false);
        expect(isPublicEmailProviderDomain('lightdash.com')).toBe(false);
    });

    it('does not flag corporate domains the package list wrongly includes', () => {
        expect(isPublicEmailProviderDomain('telekom.de')).toBe(false);
        expect(isPublicEmailProviderDomain('  Telekom.DE ')).toBe(false);
        expect(
            validateOrganizationEmailDomains(['telekom.de']),
        ).toBeUndefined();
        // Consumer domains of the same provider stay blocked
        expect(isPublicEmailProviderDomain('t-online.de')).toBe(true);
    });
});

describe('validateOrganizationEmailDomains', () => {
    it('returns undefined when all domains are allowed', () => {
        expect(
            validateOrganizationEmailDomains(['acme.com', 'acme.io']),
        ).toBeUndefined();
    });

    it('returns an error listing public providers', () => {
        expect(validateOrganizationEmailDomains(['gmail.com'])).toContain(
            'gmail.com',
        );
        expect(
            validateOrganizationEmailDomains(['acme.com', 'outlook.com']),
        ).toContain('outlook.com');
    });
});

describe('isPersonalEmail', () => {
    it('flags addresses on public providers, whatever their case', () => {
        expect(isPersonalEmail('maya@gmail.com')).toBe(true);
        expect(isPersonalEmail(' Maya@Outlook.com ')).toBe(true);
        expect(isPersonalEmail('maya@proton.me')).toBe(true);
    });

    it('accepts addresses on a company domain', () => {
        expect(isPersonalEmail('maya@acme.com')).toBe(false);
        expect(isPersonalEmail('maya@lightdash.com')).toBe(false);
        // Not consumer mail, though no organization can claim them as its own
        expect(isPersonalEmail('maya@google.com')).toBe(false);
        expect(isPersonalEmail('maya@microsoft.com')).toBe(false);
        expect(isPersonalEmail('maya@telekom.de')).toBe(false);
    });

    it('leaves an invalid address to the email check', () => {
        expect(isPersonalEmail('not-an-email')).toBe(false);
        expect(isPersonalEmail('')).toBe(false);
    });
});
