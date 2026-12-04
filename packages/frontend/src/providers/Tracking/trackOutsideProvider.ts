import { type EventData } from './types';

let latestTrack: ((event: EventData) => void) | undefined;

/** Called by TrackingProvider with its current `track`. */
export const setOutsideProviderTrack = (
    track: ((event: EventData) => void) | undefined,
): void => {
    latestTrack = track;
};

/**
 * Tracks from code that renders outside TrackingProvider, such as Mantine's
 * modals manager (its ModalsProvider sits above this provider). Does nothing
 * until a tracking provider has mounted, or when tracking is disabled.
 */
export const trackOutsideProvider = (event: EventData): void => {
    latestTrack?.(event);
};
