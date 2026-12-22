import { Request } from 'express';

// Path from the router (never the raw request line) plus the raw query string.
export const getRequestPathAndQuery = (
    req: Pick<Request, 'baseUrl' | 'path' | 'originalUrl'>,
): string => {
    const queryStart = req.originalUrl.indexOf('?');
    const fragmentStart = req.originalUrl.indexOf('#');
    const query =
        queryStart === -1 ||
        (fragmentStart !== -1 && fragmentStart < queryStart)
            ? ''
            : req.originalUrl.slice(queryStart);
    return `${req.baseUrl}${req.path}${query}`;
};
