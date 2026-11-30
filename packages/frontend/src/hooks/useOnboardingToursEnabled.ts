import { useContext } from 'react';
import AppProviderContext from '../providers/App/context';

// Reads AppProvider's health rather than observing the query, which would refetch it.
export const useOnboardingToursEnabled = (): boolean =>
    useContext(AppProviderContext)?.health.data?.onboardingTours?.enabled !==
    false;
