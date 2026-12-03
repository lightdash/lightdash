import { FeatureFlags, LightdashMode } from '@lightdash/common';
import { useServerFeatureFlag } from '../../hooks/useServerOrClientFeatureFlag';
import useApp from '../../providers/App/useApp';
import { useMobilePitchDismissed } from './mobilePitchDismissed';

export const useIsMobileSignInOffered = (): boolean => {
    const { health } = useApp();
    const { dismissed } = useMobilePitchDismissed();
    const { data: mobileAppAccessFlag } = useServerFeatureFlag(
        FeatureFlags.MobileAppAccess,
    );
    // The public demo is a shared login that must never be handed to a phone.
    if (health.data?.mode === LightdashMode.DEMO) return false;
    return mobileAppAccessFlag?.enabled === true && !dismissed;
};
