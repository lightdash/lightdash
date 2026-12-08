import { LightdashMode } from '@lightdash/common';
import {
    assertHeadlessBrowserEnabled,
    HeadlessBrowserDisabledError,
    isHeadlessBrowserEnabled,
} from './headlessBrowserPrecondition';

const config = (mode: LightdashMode, token: string | null) => {
    const connectHeaders: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};
    return { mode, headlessBrowser: { connectHeaders } };
};

describe('headless browser precondition', () => {
    it('refuses rendering on Cloud without a browser token with a 503', () => {
        const cloud = config(LightdashMode.CLOUD_BETA, null);
        expect(isHeadlessBrowserEnabled(cloud)).toBe(false);
        expect(() => assertHeadlessBrowserEnabled(cloud)).toThrow(
            HeadlessBrowserDisabledError,
        );
        expect(new HeadlessBrowserDisabledError().statusCode).toBe(503);
    });

    it('allows rendering on Cloud with a browser token', () => {
        const cloud = config(LightdashMode.CLOUD_BETA, 'browser-token');
        expect(isHeadlessBrowserEnabled(cloud)).toBe(true);
        expect(() => assertHeadlessBrowserEnabled(cloud)).not.toThrow();
    });

    it.each(
        Object.values(LightdashMode).filter(
            (mode) => mode !== LightdashMode.CLOUD_BETA,
        ),
    )('allows rendering in %s mode without a browser token', (mode) => {
        expect(isHeadlessBrowserEnabled(config(mode, null))).toBe(true);
        expect(() =>
            assertHeadlessBrowserEnabled(config(mode, null)),
        ).not.toThrow();
    });
});
