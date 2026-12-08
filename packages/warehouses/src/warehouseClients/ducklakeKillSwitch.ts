import { LightdashError } from '@lightdash/common';

// TODO: re-enable DuckLake (set to false) once catalog validation is in place.
export const DUCKLAKE_DISABLED: boolean = true;

export class DucklakeDisabledError extends LightdashError {
    constructor() {
        super({
            message:
                'DuckLake connections are temporarily unavailable. Please try again later.',
            name: 'DucklakeDisabledError',
            statusCode: 503,
            data: {},
        });
    }
}

export const ducklakeKillSwitch = {
    assertEnabled: (): void => {
        if (DUCKLAKE_DISABLED) {
            throw new DucklakeDisabledError();
        }
    },
};

export const assertDucklakeEnabled = (): void =>
    ducklakeKillSwitch.assertEnabled();
