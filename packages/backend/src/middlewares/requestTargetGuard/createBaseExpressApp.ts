import express, { Express } from 'express';
import qs from 'qs';
import { rejectNonOriginFormRequestTarget } from './requestTargetGuard';

// Express binds the query parser on the first use(), so set it before the guard.
// arrayLimit keeps long `string[]` query params as arrays (qs default is 20).
export const createBaseExpressApp = (): Express => {
    const app = express();
    app.set('query parser', (str: string) =>
        qs.parse(str, { arrayLimit: 1000 }),
    );
    app.use(rejectNonOriginFormRequestTarget);
    return app;
};
