import { LightdashError } from '@lightdash/common';
import type { LightdashConfig } from '../../config/parseConfig';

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
export const assertHeadlessBrowserEnabled = (
    config: Pick<LightdashConfig, 'headlessBrowser'>,
): void => {
    if (config.headlessBrowser.disabled) {
        throw new HeadlessBrowserDisabledError();
    }
};
