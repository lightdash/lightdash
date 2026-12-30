import type express from 'express';

export const readBearerToken = (req: express.Request): string | null => {
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
    return match ? match[1] : null;
};
