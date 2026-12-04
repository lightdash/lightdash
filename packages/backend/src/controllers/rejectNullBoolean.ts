import { ParameterError } from '@lightdash/common';
import { type RequestHandler } from 'express';

/** Body coercion turns a null boolean into false, so reject it before validation runs. */
export const rejectNullBoolean =
    (field: string): RequestHandler =>
    (req, _res, next) => {
        if (req.body?.[field] === null) {
            throw new ParameterError(`${field} must be true or false`);
        }
        next();
    };
