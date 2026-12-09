import { type Request } from 'express';
import { lightdashConfig } from '../config/lightdashConfig';
import { getClientAddress } from './clientAddress';

/**
 * Returns the client address for audit events and request logs, using this
 * deployment's proxy settings, or undefined when the request has no socket
 * address. Use it in place of `req.ip`, which is the address of the last proxy
 * when Lightdash runs behind one.
 */
export const getRequestClientAddress = (
    req: Pick<Request, 'socket' | 'get'>,
): string | undefined => {
    const address = getClientAddress(
        req,
        lightdashConfig.trustProxy,
        lightdashConfig.trustProxyHops,
    );
    return address === 'unknown' ? undefined : address;
};
