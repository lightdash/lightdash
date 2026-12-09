import { type Request } from 'express';
import { BlockList, isIP } from 'node:net';

const privateHops = new BlockList();
privateHops.addSubnet('127.0.0.0', 8, 'ipv4');
privateHops.addSubnet('10.0.0.0', 8, 'ipv4');
privateHops.addSubnet('172.16.0.0', 12, 'ipv4');
privateHops.addSubnet('192.168.0.0', 16, 'ipv4');
privateHops.addSubnet('169.254.0.0', 16, 'ipv4');
privateHops.addAddress('::1', 'ipv6');
privateHops.addSubnet('fc00::', 7, 'ipv6');
privateHops.addSubnet('fe80::', 10, 'ipv6');

// Google Cloud load balancers connect to backends from these public ranges.
const googleFrontEnds = new BlockList();
googleFrontEnds.addSubnet('35.191.0.0', 16, 'ipv4');
googleFrontEnds.addSubnet('130.211.0.0', 22, 'ipv4');

// Bounds TRUST_PROXY_HOPS and the work done on one header.
export const MAX_TRUSTED_PROXY_HOPS = 10;

// Accepts the forms proxies write: IPv4-mapped IPv6, "1.2.3.4:port" and "[v6]:port".
const normalize = (address: string): string => {
    let value = address.trim();
    const bracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(value);
    if (bracketed) {
        [, value] = bracketed;
    } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(value)) {
        value = value.slice(0, value.lastIndexOf(':'));
    }
    return value.toLowerCase().startsWith('::ffff:') &&
        isIP(value.slice(7)) === 4
        ? value.slice(7)
        : value;
};

const isIn = (list: BlockList, address: string): boolean => {
    const family = isIP(address);
    if (family === 0) return false;
    return list.check(address, family === 4 ? 'ipv4' : 'ipv6');
};

const isProxyHop = (address: string): boolean => isIn(privateHops, address);

/**
 * Returns the address of the client that sent the request. The result is the
 * socket address or a syntactically valid IP address, never raw header text.
 *
 * X-Forwarded-For is client-controlled, so it is read only when all of these
 * hold: TRUST_PROXY is on, the socket peer is a proxy (a private address, or a
 * Google Cloud front end when `trustProxyHops` is set), and the entry was
 * appended by a trusted proxy. Entries a client prepends are never returned.
 *
 * Without `trustProxyHops`, entries are read from the right and private
 * addresses are skipped. This suits a proxy on a private network, such as
 * nginx or an AWS load balancer.
 *
 * With `trustProxyHops`, the socket peer counts as the first hop and each
 * further hop is one entry from the right of the header. Use it when a proxy
 * appends its own public address: a Google Cloud load balancer appends
 * "client, load balancer", so it needs 2. A header with fewer entries than
 * expected did not come through that chain and is ignored.
 */
export const getClientAddress = (
    req: Pick<Request, 'socket' | 'get'>,
    trustProxy: boolean,
    trustProxyHops?: number,
): string => {
    const socketAddress = normalize(req.socket?.remoteAddress ?? '');
    const fallback = socketAddress || 'unknown';
    if (!trustProxy) return fallback;

    const forwarded = (req.get('x-forwarded-for') ?? '')
        .split(',')
        .map(normalize);

    if (trustProxyHops !== undefined) {
        const peerIsProxy =
            isProxyHop(socketAddress) || isIn(googleFrontEnds, socketAddress);
        if (!peerIsProxy || forwarded.length < trustProxyHops) return fallback;
        const candidate = forwarded[forwarded.length - trustProxyHops];
        return isIP(candidate) !== 0 ? candidate : fallback;
    }

    if (!isProxyHop(socketAddress)) return fallback;
    const valid = forwarded.filter((address) => isIP(address) !== 0);
    for (let i = valid.length - 1; i >= 0; i -= 1) {
        if (!isProxyHop(valid[i]) || i === 0) return valid[i];
    }
    return fallback;
};

/**
 * Returns the trace ID a Google Cloud load balancer put on the request, to
 * join application logs with load balancer logs. A client can send this header
 * too, so treat it as a correlation hint, not as proof of where a request came
 * from. Only a well-formed ID is returned.
 */
export const getCloudTraceId = (
    req: Pick<Request, 'headers'>,
): string | undefined => {
    const header = req.headers['x-cloud-trace-context'];
    if (typeof header !== 'string') return undefined;
    return /^([0-9a-f]{32})(?:\/\d{1,20})?(?:;o=[01])?$/i
        .exec(header)?.[1]
        .toLowerCase();
};
