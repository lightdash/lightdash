import { LightdashError } from '@lightdash/common';
import type { HeadlessBrowserConfig } from '../../config/parseConfig';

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

type HeadlessBrowserPreconditionConfig = {
    headlessBrowser: Pick<HeadlessBrowserConfig, 'connectHeaders'>;
};

// The browser must refuse unauthenticated connections, so rendering requires its token.
export const isHeadlessBrowserEnabled = (
    config: HeadlessBrowserPreconditionConfig,
): boolean => Boolean(config.headlessBrowser.connectHeaders.Authorization);

/** Call before connecting to the browser or signing it in. */
export const assertHeadlessBrowserEnabled = (
    config: HeadlessBrowserPreconditionConfig,
): void => {
    if (!isHeadlessBrowserEnabled(config)) {
        throw new HeadlessBrowserDisabledError();
    }
};
