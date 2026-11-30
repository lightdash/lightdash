import useHealth from './health/useHealth';

export const useOnboardingToursEnabled = (): boolean =>
    useHealth().data?.onboardingTours.enabled !== false;
