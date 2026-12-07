import {
    assertHeadlessBrowserEnabled,
    HEADLESS_BROWSER_DISABLED,
    HeadlessBrowserDisabledError,
} from './headlessBrowserKillSwitch';

describe('headless browser kill switch', () => {
    it('is off and refuses with a 503', () => {
        expect(HEADLESS_BROWSER_DISABLED).toBe(true);
        expect(() => assertHeadlessBrowserEnabled()).toThrow(
            HeadlessBrowserDisabledError,
        );
        expect(new HeadlessBrowserDisabledError().statusCode).toBe(503);
    });
});
