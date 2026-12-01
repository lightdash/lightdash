import {
    type AccessRequest,
    type AccessRequestDecision,
    type ApiError,
    type ManagedGroupMember,
    type RequestableGroup,
    type SpaceAccessRequestStatus,
} from '@lightdash/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import useToaster from '../../hooks/toaster/useToaster';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';

const KEY = 'access_requests';
const BASE = '/access-requests';

export const useAccessRequestsToReview = () => {
    const lightdashApi = useLightdashApi();
    return useQuery<AccessRequest[], ApiError>([KEY, 'review'], () =>
        lightdashApi<AccessRequest[]>({
            url: BASE,
            method: 'GET',
            body: undefined,
        }),
    );
};

export const useSpaceAccessRequestStatus = (
    spaceUuid: string | undefined,
    enabled = true,
) => {
    const lightdashApi = useLightdashApi();
    return useQuery<SpaceAccessRequestStatus, ApiError>(
        [KEY, 'space', spaceUuid],
        () =>
            lightdashApi<SpaceAccessRequestStatus>({
                url: `${BASE}/spaces/${spaceUuid}`,
                method: 'GET',
                body: undefined,
            }),
        { enabled: !!spaceUuid && enabled, retry: false },
    );
};

export const useRequestableSpaces = (projectUuid: string | undefined) => {
    const lightdashApi = useLightdashApi();
    return useQuery<SpaceAccessRequestStatus[], ApiError>(
        [KEY, 'requestable_spaces', projectUuid],
        () =>
            lightdashApi<SpaceAccessRequestStatus[]>({
                url: `${BASE}/projects/${projectUuid}/spaces`,
                method: 'GET',
                body: undefined,
            }),
        { enabled: !!projectUuid },
    );
};

export const useRequestableGroups = () => {
    const lightdashApi = useLightdashApi();
    return useQuery<RequestableGroup[], ApiError>([KEY, 'groups'], () =>
        lightdashApi<RequestableGroup[]>({
            url: `${BASE}/groups`,
            method: 'GET',
            body: undefined,
        }),
    );
};

export const useManagedGroupMembers = (groupUuid: string | undefined) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ManagedGroupMember[], ApiError>(
        [KEY, 'group_members', groupUuid],
        () =>
            lightdashApi<ManagedGroupMember[]>({
                url: `${BASE}/groups/${groupUuid}/members`,
                method: 'GET',
                body: undefined,
            }),
        { enabled: !!groupUuid },
    );
};

type Action =
    | { type: 'requestSpace'; spaceUuid: string }
    | { type: 'setSpaceRequestable'; spaceUuid: string; allow: boolean }
    | { type: 'requestGroup'; groupUuid: string }
    | { type: 'setGroupRequestable'; groupUuid: string; allow: boolean }
    | { type: 'addMember'; groupUuid: string; email: string }
    | {
          type: 'setManager';
          groupUuid: string;
          userUuid: string;
          isManager: boolean;
      }
    | { type: 'removeMember'; groupUuid: string; userUuid: string }
    | {
          type: 'resolve';
          accessRequestUuid: string;
          decision: AccessRequestDecision;
      };

const toRequest = (
    action: Action,
): { url: string; method: 'POST' | 'PATCH' | 'DELETE'; body?: object } => {
    switch (action.type) {
        case 'requestSpace':
            return { url: `/spaces/${action.spaceUuid}`, method: 'POST' };
        case 'setSpaceRequestable':
            return {
                url: `/spaces/${action.spaceUuid}`,
                method: 'PATCH',
                body: { allowAccessRequests: action.allow },
            };
        case 'requestGroup':
            return { url: `/groups/${action.groupUuid}`, method: 'POST' };
        case 'setGroupRequestable':
            return {
                url: `/groups/${action.groupUuid}`,
                method: 'PATCH',
                body: { allowJoinRequests: action.allow },
            };
        case 'addMember':
            return {
                url: `/groups/${action.groupUuid}/members`,
                method: 'POST',
                body: { email: action.email },
            };
        case 'setManager':
            return {
                url: `/groups/${action.groupUuid}/members/${action.userUuid}`,
                method: 'PATCH',
                body: { isManager: action.isManager },
            };
        case 'removeMember':
            return {
                url: `/groups/${action.groupUuid}/members/${action.userUuid}`,
                method: 'DELETE',
            };
        case 'resolve':
            return {
                url: `/${action.accessRequestUuid}/resolve`,
                method: 'POST',
                body: { decision: action.decision },
            };
        default:
            throw new Error('Unknown access request action');
    }
};

const SUCCESS_MESSAGES: Record<Action['type'], string> = {
    requestSpace: 'Access requested',
    setSpaceRequestable: 'Space updated',
    requestGroup: 'Request sent',
    setGroupRequestable: 'Group updated',
    addMember: 'Member added',
    setManager: 'Member updated',
    removeMember: 'Member removed',
    resolve: 'Request resolved',
};

/** One mutation for every access-request write; refreshes everything it could affect. */
export const useAccessRequestAction = () => {
    const lightdashApi = useLightdashApi();
    const queryClient = useQueryClient();
    const { showToastSuccess, showToastApiError } = useToaster();
    return useMutation<null, ApiError, Action>(
        (action) => {
            const { url, method, body } = toRequest(action);
            return lightdashApi<null>({
                url: `${BASE}${url}`,
                method,
                body: body ? JSON.stringify(body) : undefined,
            });
        },
        {
            onSuccess: async (_, action) => {
                await queryClient.invalidateQueries([KEY]);
                if (action.type === 'resolve') {
                    await queryClient.invalidateQueries(['space_access']);
                    await queryClient.invalidateQueries(['space']);
                }
                showToastSuccess({ title: SUCCESS_MESSAGES[action.type] });
            },
            onError: ({ error }) => {
                showToastApiError({
                    title: 'Something went wrong',
                    apiError: error,
                });
            },
        },
    );
};
