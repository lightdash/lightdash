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

    it('leaves a credential too short to be a secret, so the data keeps the word', () => {
        expect(redactCredentials('{"plan":"demo"}', ['demo'])).toBe(
            '{"plan":"demo"}',
        );
    });

    it('leaves the text alone without credentials', () => {
        expect(redactCredentials('body', [null, undefined, ''])).toBe('body');
    });
});
