import useHealth from './health/useHealth';

/** Off means tours never open on their own (DISABLE_ONBOARDING_TOURS); replays still work. */
export const useOnboardingToursEnabled = (): boolean =>
    useHealth().data?.onboardingTours.enabled !== false;
