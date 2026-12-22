import { createHmac } from 'crypto';
import { lightdashConfig } from '../config/lightdashConfig';

const AUDIT_HASH_VERSION = 'v1';

const deriveAuditHashKey = (secret: string): Buffer =>
    createHmac('sha256', secret)
        .update(`audit-hash-${AUDIT_HASH_VERSION}`)
        .digest();

export const getAuditHashKeyId = (
    secret = lightdashConfig.lightdashSecrets.active,
): string => {
    const fingerprint = createHmac('sha256', deriveAuditHashKey(secret))
        .update(`audit-hash-key-id-${AUDIT_HASH_VERSION}`)
        .digest('hex')
        .slice(0, 12);
    return `${AUDIT_HASH_VERSION}:${fingerprint}`;
};

export const hashAuditDestination = (
    kind:
        | 'email'
        | 'slack'
        | 'slack_user'
        | 'slack_preview'
        | 'persistent_download'
        | 'download_file'
        | 'data_app_image'
        | 'data_app_thumbnail'
        | 'gsheets'
        | 'msteams'
        | 'googlechat',
    destination: string,
    secret = lightdashConfig.lightdashSecrets.active,
): string =>
    createHmac('sha256', deriveAuditHashKey(secret))
        .update(JSON.stringify(['scheduler.destination.v1', kind, destination]))
        .digest('hex')
        .slice(0, 32);
