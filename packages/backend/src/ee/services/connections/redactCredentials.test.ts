import { redactCredentials } from './redactCredentials';

describe('redactCredentials', () => {
    it('replaces every occurrence of each credential', () => {
        expect(
            redactCredentials('a token-one b token-two c token-one', [
                'token-one',
                'token-two',
            ]),
        ).toBe('a [REDACTED] b [REDACTED] c [REDACTED]');
    });

    it('replaces a credential echoed inside a URL', () => {
        const credential = 'k/1+2 =?&';
        expect(
            redactCredentials(
                `https://api.example.com/x?key=${encodeURIComponent(credential)}&page=2`,
                [credential],
            ),
        ).toBe('https://api.example.com/x?key=[REDACTED]&page=2');
        expect(redactCredentials('key=k%2F1%2B2+%3D%3F%26', [credential])).toBe(
            'key=[REDACTED]',
        );
    });

    it('replaces a credential echoed inside a JSON string', () => {
        const credential = 'p"a\\ss\nword';
        expect(
            JSON.parse(
                redactCredentials(JSON.stringify({ sent: credential }), [
                    credential,
                ]),
            ),
        ).toEqual({ sent: '[REDACTED]' });
    });

    describe('a stored Authorization value', () => {
        const pair = 'service-account:s3cret-value';
        const blob = Buffer.from(pair).toString('base64');

        it('replaces the blob echoed without its scheme', () => {
            expect(redactCredentials(`sent ${blob}`, [`Basic ${blob}`])).toBe(
                'sent [REDACTED]',
            );
            expect(
                redactCredentials('sent token-value-1', [
                    'Bearer token-value-1',
                ]),
            ).toBe('sent [REDACTED]');
        });

        it('replaces a Basic pair echoed decoded, whole or as its secret', () => {
            const redact = (text: string) =>
                redactCredentials(text, [`Basic ${blob}`]);
            expect(redact(`login ${pair} failed`)).toBe(
                'login [REDACTED] failed',
            );
            expect(redact('secret s3cret-value is wrong')).toBe(
                'secret [REDACTED] is wrong',
            );
        });

        it('replaces the name half when it is the key, with no secret after it', () => {
            const keyOnly = Buffer.from('key-value-12345:').toString('base64');
            expect(
                redactCredentials('bad key key-value-12345 given', [
                    `Basic ${keyOnly}`,
                ]),
            ).toBe('bad key [REDACTED] given');
        });

        it('replaces a blob sent under any scheme', () => {
            expect(
                redactCredentials('sent token-value-1', [
                    'Token token-value-1',
                ]),
            ).toBe('sent [REDACTED]');
        });

        it('leaves the name half of the pair, so the data keeps the word', () => {
            expect(
                redactCredentials('account service-account', [`Basic ${blob}`]),
            ).toBe('account service-account');
        });
    });

    it('leaves a credential too short to be a secret, so the data keeps the word', () => {
        expect(redactCredentials('{"plan":"demo"}', ['demo'])).toBe(
            '{"plan":"demo"}',
        );
    });

    it('leaves the text alone without credentials', () => {
        expect(redactCredentials('body', [null, undefined, ''])).toBe('body');
    });
});
