import { type ApiSuccess } from './api/success';

export const PROVISIONING_MAX_TOKEN_AGE_SECONDS = 300;

export type ProvisionOrganizationRequest = {
    organizationName: string;
    ownerEmail: string;
    ownerPassword: string;
};

export type ProvisionedOrganization = {
    organizationUuid: string;
    userUuid: string;
};

export type ApiProvisionOrganizationResponse =
    ApiSuccess<ProvisionedOrganization>;

export type ProvisionInvitedOrganizationRequest = {
    organizationName: string;
    adminEmails: string[];
};

export type ProvisionedAdmin = {
    email: string;
    userUuid: string;
    /** 'joined': a verified account with no organization was added directly. */
    status: 'invited' | 'joined';
    /** null when status is 'joined' */
    inviteExpiresAt: Date | null;
    /** false when status is 'joined' */
    inviteEmailSent: boolean;
};

export type ProvisionedInvitedOrganization = {
    organizationUuid: string;
    admins: ProvisionedAdmin[];
};

export type ApiProvisionInvitedOrganizationResponse =
    ApiSuccess<ProvisionedInvitedOrganization>;
