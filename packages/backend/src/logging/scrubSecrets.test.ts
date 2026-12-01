import { scrubSecrets } from './scrubSecrets';

describe('scrubSecrets', () => {
    it('redacts Stripe secret and restricted keys', () => {
        expect(
            scrubSecrets(
                'tried rk_live_51Habcdefghijkl and sk_test_51Habcdefghijkl',
            ),
        ).toBe('tried [redacted] and [redacted]');
    });

    it('keeps Stripe publishable keys and object ids', () => {
        expect(scrubSecrets('pk_live_51Habcdefghijkl ch_3Habcdefghijkl')).toBe(
            'pk_live_51Habcdefghijkl ch_3Habcdefghijkl',
        );
    });

    it('redacts Airtable personal access tokens', () => {
        const token = `patAbCdEfGhIjKlMn.${'a1'.repeat(32)}`;
        expect(scrubSecrets(`Airtable token ${token} was refused`)).toBe(
            'Airtable token [redacted] was refused',
        );
    });

    it('redacts Statsig Console API keys', () => {
        const key = `console-${'aB3'.repeat(14)}`;
        expect(scrubSecrets(`Statsig key ${key} was refused`)).toBe(
            'Statsig key [redacted] was refused',
        );
    });
});
