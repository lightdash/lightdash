import { LightdashMode } from '@lightdash/common';
import { useContext } from 'react';
import AppProviderContext from '../providers/App/context';
import { type AppContext } from '../providers/App/types';

/** Set to `1` in localStorage to get first-visit auto-start back while building a tour. */
export const TOUR_AUTO_START_OVERRIDE_KEY = 'ld.tours.autoStart';

const isOverridden = (): boolean => {
    try {
        return localStorage.getItem(TOUR_AUTO_START_OVERRIDE_KEY) === '1';
    } catch {
        return false;
    }
};

/** Tours only open on purpose in local development and PR previews. */
export const useIsTourAutoStartSuppressed = (): boolean => {
    // Read without `useApp` so the tour hooks keep working outside an AppProvider
    const app: AppContext | undefined = useContext(AppProviderContext);
    const mode = app?.health.data?.mode;
    return (
        (mode === LightdashMode.DEV || mode === LightdashMode.PR) &&
        !isOverridden()
    );
};
