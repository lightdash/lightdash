import { ParameterError } from '@lightdash/common';
import { RequestHandler } from 'express';

// Refuses any request line that is not a path (absolute-form, authority-form, `*`).
export const rejectNonOriginFormRequestTarget: RequestHandler = (
    req,
    res,
    next,
) => {
    if (typeof req.url === 'string' && req.url.startsWith('/')) {
        next();
        return;
    }
    const error = new ParameterError('Invalid request target');
    res.status(error.statusCode).send({
        status: 'error',
        error: {
            statusCode: error.statusCode,
            name: error.name,
            message: error.message,
            data: error.data,
        },
    });
};
