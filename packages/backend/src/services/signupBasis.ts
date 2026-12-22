export type SignupBasis =
    | 'open'
    | 'first_organization'
    | 'allowed_domain'
    | 'trusted_provisioner';

export const SIGNUP_CLOSED_USER_MESSAGE =
    "New accounts can't be created on this instance. Ask an existing admin for an invite link.";

export const SIGNUP_CLOSED_ORGANIZATION_MESSAGE =
    "New organizations can't be created on this instance. Ask an existing admin for an invite link.";
