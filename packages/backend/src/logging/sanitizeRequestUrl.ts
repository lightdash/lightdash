import qs from 'qs';
import { redactFileAccessPath } from './redactFileAccessPath';

export const sanitizeRequestUrl = (url: string): string => {
    const sanitizedUrl = redactFileAccessPath(url)
        .replace(
            /^((?:\/[^/?#]+)*\/api\/v2\/user\/agent-connections\/requests\/)[^/?#]+((?:\/(?:decision|completion))?\/?)(?=[?#]|$)/i,
            '$1[REDACTED]$2',
        )
        // An invite code activates the account. Route templates (`:code`) are kept.
        .replace(
            /^((?:[a-z]+ )?(?:https?:\/\/[^/?#]+)?(?:\/[^/?#]+)*\/(?:api\/v1\/invite-links|invite)\/)(?![:{])[^/?#]+/i,
            '$1[REDACTED]',
        );
    const queryStart = sanitizedUrl.indexOf('?');
    if (queryStart === -1) return sanitizedUrl;
    const fragmentStart = sanitizedUrl.indexOf('#');
    if (fragmentStart !== -1 && fragmentStart < queryStart) return sanitizedUrl;
    const queryEnd = fragmentStart === -1 ? sanitizedUrl.length : fragmentStart;
    const query = sanitizedUrl.slice(queryStart + 1, queryEnd);
    const sanitized = query.split('&').map((pair) => {
        const separator = pair.indexOf('=');
        if (separator === -1) return pair;
        const rawName = pair.slice(0, separator);
        let names: string[];
        try {
            names = Object.keys(
                qs.parse(`${rawName}=x`, { arrayLimit: 1000 }),
            ).map((name) => name.toLowerCase());
        } catch {
            return `${rawName}=[REDACTED]`;
        }
        if (
            names.some((name) =>
                [
                    'downloadtoken',
                    'code',
                    'state',
                    'access_token',
                    'refresh_token',
                    'agent_request',
                    'invitecode',
                ].includes(name),
            )
        ) {
            return `${rawName}=[REDACTED]`;
        }
        return pair;
    });
    return `${sanitizedUrl.slice(0, queryStart + 1)}${sanitized.join('&')}${sanitizedUrl.slice(queryEnd)}`;
};
