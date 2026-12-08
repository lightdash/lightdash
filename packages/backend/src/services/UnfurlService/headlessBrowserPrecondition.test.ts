import {
    assertHeadlessBrowserEnabled,
    HeadlessBrowserDisabledError,
    isHeadlessBrowserEnabled,
} from './headlessBrowserPrecondition';

const config = (connectHeaders: Record<string, string>) => ({
    headlessBrowser: { connectHeaders },
});

describe('headless browser precondition', () => {
    it('refuses rendering without a browser token with a 503', () => {
        expect(isHeadlessBrowserEnabled(config({}))).toBe(false);
        expect(() => assertHeadlessBrowserEnabled(config({}))).toThrow(
            HeadlessBrowserDisabledError,
        );
        expect(new HeadlessBrowserDisabledError().statusCode).toBe(503);
    });

    it('allows rendering with a browser token', () => {
        const withToken = config({ Authorization: 'Bearer browser-token' });
        expect(isHeadlessBrowserEnabled(withToken)).toBe(true);
        expect(() => assertHeadlessBrowserEnabled(withToken)).not.toThrow();
    });
});
