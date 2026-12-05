import { LightdashInstallType, LightdashMode } from '@lightdash/common';
import { type LightdashConfig } from './parseConfig';

export const isLocalDbtEnabled = (
    lightdashConfig: Pick<LightdashConfig, 'mode'>,
): boolean =>
    process.env.LIGHTDASH_INSTALL_TYPE !== LightdashInstallType.HEROKU &&
    lightdashConfig.mode !== LightdashMode.CLOUD_BETA;
