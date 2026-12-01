export type AccessRequestResourceType = 'space' | 'group';

export type AccessRequestStatus = 'pending' | 'approved' | 'denied';

export type AccessRequestDecision = 'approve' | 'deny';

export type AccessRequest = {
    accessRequestUuid: string;
    resourceType: AccessRequestResourceType;
    resourceUuid: string;
    resourceName: string;
    /** Set for space requests, so the UI can link to the space */
    projectUuid: string | null;
    status: AccessRequestStatus;
    requestedByUserUuid: string;
    requestedByName: string;
    requestedByEmail: string | null;
    createdAt: Date;
};

export type SpaceAccessRequestStatus = {
    spaceUuid: string;
    /** Only returned when the space accepts access requests */
    spaceName: string | null;
    allowAccessRequests: boolean;
    hasAccess: boolean;
    hasPendingRequest: boolean;
};

export type RequestableGroup = {
    groupUuid: string;
    name: string;
    memberCount: number;
    allowJoinRequests: boolean;
    isMember: boolean;
    isManager: boolean;
    /** True for group managers and for users who can manage every group */
    canManage: boolean;
    hasPendingRequest: boolean;
};

export type ManagedGroupMember = {
    userUuid: string;
    firstName: string;
    lastName: string;
    email: string | null;
    isManager: boolean;
};

export type ApiAccessRequestsResponse = {
    status: 'ok';
    results: AccessRequest[];
};

export type ApiSpaceAccessRequestStatusResponse = {
    status: 'ok';
    results: SpaceAccessRequestStatus;
};

export type ApiRequestableSpacesResponse = {
    status: 'ok';
    results: SpaceAccessRequestStatus[];
};

export type ApiRequestableGroupsResponse = {
    status: 'ok';
    results: RequestableGroup[];
};

export type ApiManagedGroupMembersResponse = {
    status: 'ok';
    results: ManagedGroupMember[];
};

export type UpdateSpaceAccessRequestSettings = {
    allowAccessRequests: boolean;
};

export type UpdateGroupAccessRequestSettings = {
    allowJoinRequests: boolean;
};

export type AddManagedGroupMember = {
    email: string;
};

export type UpdateManagedGroupMember = {
    isManager: boolean;
};

export type ResolveAccessRequest = {
    decision: AccessRequestDecision;
};
