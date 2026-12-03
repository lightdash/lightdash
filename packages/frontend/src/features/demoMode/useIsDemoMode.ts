import { LightdashMode } from '@lightdash/common';
import useApp from '../../providers/App/useApp';

/** Whether this instance is the public demo (`LIGHTDASH_MODE=demo`). */
export const useIsDemoMode = (): boolean =>
    useApp().health.data?.mode === LightdashMode.DEMO;
