import { FeatureFlags } from '@lightdash/common';
import { useServerFeatureFlag } from './useServerOrClientFeatureFlag';

export const useIndividualDbtSourceCompileEnabled = (): boolean => {
    const flag = useServerFeatureFlag(FeatureFlags.IndividualDbtSourceCompile);
    return flag.data?.enabled === true;
};
