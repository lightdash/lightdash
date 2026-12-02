import type {
    ApiCompleteUserOnboardingTourRequest,
    ApiError,
    UserOnboarding,
    UserOnboardingTour,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { type LightdashApi } from '../api';
import { isScopeTourRunning } from '../features/scopeTours/isScopeTourRunning';
import { useLightdashApi } from '../providers/LightdashApi/useLightdashApi';
import { useIsTourAutoStartSuppressed } from './useIsTourAutoStartSuppressed';
import { type TourTracking } from './useTourTracking';

const USER_ONBOARDING_QUERY_KEY = 'user-onboarding';

const getUserOnboarding = (lightdashApi: LightdashApi) =>
    lightdashApi<UserOnboarding>({
        url: '/user/onboarding',
        method: 'GET',
        body: undefined,
    });

const completeUserOnboardingTour = (
    lightdashApi: LightdashApi,
    tour: UserOnboardingTour,
) =>
    lightdashApi<undefined>({
        url: '/user/onboarding',
        method: 'POST',
        body: JSON.stringify({
            tour,
        } satisfies ApiCompleteUserOnboardingTourRequest),
    });

type UseOnboardingTourArgs = {
    tour: UserOnboardingTour;
    /** Gate the fetch off while the feature can't show the tour anyway. */
    enabled?: boolean;
};

type UseOnboardingTourResult = {
    /** Undefined while loading, then whether the user has completed this tour. */
    isCompleted: boolean | undefined;
    /** True once we know the tour hasn't been completed and it wasn't just closed. */
    shouldShow: boolean;
    /** Close the tour and persist the seen-flag server-side. */
    closeTour: () => void;
    /** The tour's analytics identity. */
    tracking: TourTracking;
};

/**
 * Server-persisted analogue of `useGuidedTour`: the seen-flag lives in the
 * `user_onboarding` table so a tour shows once per user across devices. Pair
 * with the `<GuidedTour>` component for the spotlight rendering.
 */
export const useOnboardingTour = ({
    tour,
    enabled = true,
}: UseOnboardingTourArgs): UseOnboardingTourResult => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const [isDismissed, setIsDismissed] = useState(false);
    const isAutoStartSuppressed = useIsTourAutoStartSuppressed();

    const { data } = useQuery<UserOnboarding, ApiError>({
        queryKey: [USER_ONBOARDING_QUERY_KEY],
        queryFn: () => getUserOnboarding(lightdashApi),
        enabled,
        staleTime: Infinity,
    });

    const { mutate } = useMutation<undefined, ApiError, UserOnboardingTour>({
        mutationFn: (tour: UserOnboardingTour) =>
            completeUserOnboardingTour(lightdashApi, tour),
        // Written before the request lands, so other mounted copies of a tour close at once.
        onMutate: (completedTour) => {
            queryClient.setQueryData<UserOnboarding>(
                [USER_ONBOARDING_QUERY_KEY],
                (previous) =>
                    previous
                        ? {
                              completedTours: {
                                  ...previous.completedTours,
                                  [completedTour]: true,
                              },
                          }
                        : previous,
            );
        },
    });

    const isCompleted = data ? data.completedTours[tour] === true : undefined;

    const closeTour = useCallback(() => {
        setIsDismissed(true);
        mutate(tour);
    }, [mutate, tour]);

    const tracking = useMemo(() => ({ tour }), [tour]);

    return {
        tracking,
        isCompleted,
        shouldShow:
            enabled &&
            !isScopeTourRunning() &&
            !isAutoStartSuppressed &&
            !isDismissed &&
            isCompleted === false,
        closeTour,
    };
};
