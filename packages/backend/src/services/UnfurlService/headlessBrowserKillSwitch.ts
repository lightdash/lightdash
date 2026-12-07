import { LightdashError } from '@lightdash/common';

// TODO: re-enable the headless browser (set to false) once image and PDF
// rendering is safe to turn back on.
export const HEADLESS_BROWSER_DISABLED: boolean = true;

export class HeadlessBrowserDisabledError extends LightdashError {
    constructor() {
        super({
            message:
                'Image and PDF exports are temporarily unavailable. Please try again later.',
            name: 'HeadlessBrowserDisabledError',
            statusCode: 503,
            data: {},
        });
    }
}

/**
 * Kill switch for every feature that renders through the headless browser.
 * Call before connecting to the browser or signing it in.
 */
export const assertHeadlessBrowserEnabled = (): void => {
    if (HEADLESS_BROWSER_DISABLED) {
        throw new HeadlessBrowserDisabledError();
    }
};
