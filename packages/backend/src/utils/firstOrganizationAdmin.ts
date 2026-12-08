import { LightdashMode } from '@lightdash/common';
import { type LightdashConfig } from '../config/parseConfig';

export const canCreateFirstOrganization = (
    config: Pick<LightdashConfig, 'mode' | 'auth'>,
    email: string | undefined,
): boolean => {
    const { firstAdminEmail } = config.auth;
    if (firstAdminEmail !== undefined) {
        return email?.trim().toLowerCase() === firstAdminEmail;
    }
    return config.mode !== LightdashMode.CLOUD_BETA;
};
