import { type FC } from 'react';
import Callout from '../../components/common/Callout';
import { useIsDemoMode } from './useIsDemoMode';

/** The one line above every settings page on the public demo. */
export const DemoSettingsNotice: FC = () => {
    const isDemoMode = useIsDemoMode();
    if (!isDemoMode) return null;
    return (
        <Callout variant="info" mb="lg">
            This is a public demo. Settings are shown read-only.
        </Callout>
    );
};
