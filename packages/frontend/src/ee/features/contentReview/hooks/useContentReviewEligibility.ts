import {
    ContentReviewContentType,
    ContentReviewRequestType,
    type ContentReviewRequest,
} from '@lightdash/common';
import { useMemo } from 'react';
import {
    usePersonalSpace,
    useSpaceSummaries,
} from '../../../../hooks/useSpaces';
import { getPersonalSpaceTreeUuids, getSpaceTreeUuids } from '../utils';
import { useContentReviewAvailability } from './useContentReviewAvailability';
import { usePendingContentReviewRequest } from './useContentReviewRequests';

type ContentReviewEligibility = {
    isAvailable: boolean;
    // How a request for this content would be reviewed; null when the content
    // cannot be submitted from here, whoever is asking
    requestType: ContentReviewRequestType | null;
    pendingRequest: ContentReviewRequest | null;
    canRequest: boolean;
};

// Content in the viewer's own personal space is promoted into a shared space.
// Content already in a shared space is verified where it is, which needs edit
// rights on that space. Someone else's personal content cannot be submitted.
export const useContentReviewEligibility = ({
    projectUuid,
    contentType,
    contentUuid,
    spaceUuid,
    canEdit,
    enabled = true,
}: {
    projectUuid: string | undefined;
    contentType: ContentReviewContentType;
    contentUuid: string | undefined;
    spaceUuid: string | null | undefined;
    canEdit: boolean;
    // Lists pass the menu's open state so a page of rows does not look up
    // every pending request at once
    enabled?: boolean;
}): ContentReviewEligibility => {
    const { isAvailable } = useContentReviewAvailability();
    const isActive = isAvailable && enabled && !!spaceUuid;
    const { data: personalSpace } = usePersonalSpace(projectUuid, {
        enabled: isActive,
    });
    const isOwnPersonalRoot =
        !!personalSpace && !!spaceUuid && spaceUuid === personalSpace.uuid;
    const { data: spaces } = useSpaceSummaries(projectUuid, true, {
        enabled: isActive && !isOwnPersonalRoot,
    });
    const requestType = useMemo((): ContentReviewRequestType | null => {
        if (!spaceUuid) return null;
        if (isOwnPersonalRoot) return ContentReviewRequestType.PROMOTE;
        if (spaces === undefined) return null;
        const ownPersonalUuids = personalSpace
            ? getSpaceTreeUuids(spaces, [personalSpace.uuid])
            : new Set<string>();
        if (ownPersonalUuids.has(spaceUuid)) {
            return ContentReviewRequestType.PROMOTE;
        }
        const anyPersonalUuids = getPersonalSpaceTreeUuids(
            spaces,
            personalSpace?.uuid,
        );
        if (anyPersonalUuids.has(spaceUuid)) return null;
        // SQL charts have no verification, so there is nothing to approve
        if (contentType === ContentReviewContentType.SQL_CHART) return null;
        return ContentReviewRequestType.VERIFY_IN_PLACE;
    }, [contentType, isOwnPersonalRoot, personalSpace, spaceUuid, spaces]);
    const hasEditAccess =
        requestType === ContentReviewRequestType.PROMOTE || canEdit;
    const pending = usePendingContentReviewRequest(
        projectUuid,
        contentType,
        contentUuid,
        isActive && requestType !== null,
    );
    return {
        isAvailable,
        requestType,
        pendingRequest: pending.data ?? null,
        canRequest:
            isActive &&
            requestType !== null &&
            hasEditAccess &&
            pending.isSuccess &&
            pending.data === null,
    };
};
