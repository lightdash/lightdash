import { AuthorizationError, LightdashMode } from '@lightdash/common';
import type { NextFunction, Request, Response } from 'express';
import {
    createDemoModeWriteGuard,
    DEMO_MODE_ALLOWED_WRITES,
    isAllowedInDemo,
} from './demoModeWriteGuard';

const projectUuid = '3675b69e-8324-4110-bdca-059031aa8da3';

const callGuard = (mode: LightdashMode, method: string, path: string) => {
    const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
    createDemoModeWriteGuard({ mode })(
        { method, path } as Request,
        {} as Response,
        next,
    );
    return next;
};

describe('createDemoModeWriteGuard', () => {
    test.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
        'refuses %s on a route that is not allow-listed in demo mode',
        (method) => {
            const next = callGuard(
                LightdashMode.DEMO,
                method,
                `/api/v1/projects/${projectUuid}/spaces`,
            );

            expect(next).toHaveBeenCalledTimes(1);
            const error = next.mock.calls[0][0];
            expect(error).toBeInstanceOf(AuthorizationError);
            expect(error.statusCode).toBe(401);
            expect(error.message).toBe('Action not available in demo');
        },
    );

    test.each(['GET', 'HEAD', 'OPTIONS'])(
        'lets %s through in demo mode',
        (method) => {
            const next = callGuard(
                LightdashMode.DEMO,
                method,
                `/api/v1/projects/${projectUuid}/spaces`,
            );

            expect(next).toHaveBeenCalledWith();
        },
    );

    test('lets an allow-listed write through in demo mode', () => {
        const next = callGuard(
            LightdashMode.DEMO,
            'POST',
            `/api/v2/projects/${projectUuid}/query/metric-query`,
        );

        expect(next).toHaveBeenCalledWith();
    });

    test.each(['runMetricTotal', 'runMetricSeries', 'compileMetricTotalQuery'])(
        'lets the metrics explorer %s read through in demo mode',
        (action) => {
            const next = callGuard(
                LightdashMode.DEMO,
                'POST',
                `/api/v1/projects/${projectUuid}/metricsExplorer/orders/total_revenue/${action}`,
            );

            expect(next).toHaveBeenCalledWith();
        },
    );

    test('still refuses raw SQL queries in demo mode', () => {
        const next = callGuard(
            LightdashMode.DEMO,
            'POST',
            `/api/v2/projects/${projectUuid}/query/sql`,
        );

        expect(next.mock.calls[0][0]).toBeInstanceOf(AuthorizationError);
    });

    test.each(
        Object.values(LightdashMode).filter(
            (mode) => mode !== LightdashMode.DEMO,
        ),
    )('does nothing in %s mode', (mode) => {
        const next = callGuard(
            mode,
            'POST',
            `/api/v1/projects/${projectUuid}/spaces`,
        );

        expect(next).toHaveBeenCalledWith();
    });
});

describe('isAllowedInDemo', () => {
    test('matches the way express routes: any case, optional trailing slash', () => {
        expect(isAllowedInDemo('post', '/api/v1/login')).toBe(true);
        expect(isAllowedInDemo('POST', '/API/V1/LOGIN/')).toBe(true);
    });

    test('a parameter matches one path segment only', () => {
        expect(
            isAllowedInDemo(
                'POST',
                `/api/v2/projects/${projectUuid}/extra/query/metric-query`,
            ),
        ).toBe(false);
        expect(
            isAllowedInDemo('POST', '/api/v2/projects//query/metric-query'),
        ).toBe(false);
    });

    test('checks the method as well as the path', () => {
        expect(isAllowedInDemo('DELETE', '/api/v1/login')).toBe(false);
    });

    test('allow list entries are unique', () => {
        const keys = DEMO_MODE_ALLOWED_WRITES.map(
            ({ method, path }) => `${method} ${path}`,
        );
        expect(new Set(keys).size).toBe(keys.length);
    });
});
