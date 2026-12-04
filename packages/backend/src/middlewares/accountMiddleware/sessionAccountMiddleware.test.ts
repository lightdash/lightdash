import { assertRegisteredAccount, LightdashMode } from '@lightdash/common';
import { createHash } from 'crypto';
import express from 'express';
import { toSessionUser } from '../../auth/account/account';
import {
    buildAccount,
    defaultSessionUser,
} from '../../auth/account/account.mock';
import { lightdashConfig } from '../../config/lightdashConfig';
import { sessionAccountMiddleware } from './sessionAccountMiddleware';

vi.mock('../../config/lightdashConfig', async () => {
    const { lightdashConfigMock } =
        await import('../../config/lightdashConfig.mock');
    return { lightdashConfig: { ...lightdashConfigMock } };
});

describe('sessionAccountMiddleware', () => {
    const defaultRequest = {
        headers: {},
    } as express.Request;
    const mockResponse = {} as express.Response;
    const mockNext = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        lightdashConfig.mode = LightdashMode.DEFAULT;
    });

    describe('when req.user is not present', () => {
        it('should not attach an account and call next()', () => {
            const request = defaultRequest;
            sessionAccountMiddleware(request, mockResponse, mockNext);

            expect(request.account).toBeUndefined();
            expect(mockNext).toHaveBeenCalledWith();
        });
    });

    describe('when req.account is already present', () => {
        it('should preserve the existing account and call next()', () => {
            const existingAccount = buildAccount({ accountType: 'session' });

            const request = {
                ...defaultRequest,
                user: defaultSessionUser,
                account: existingAccount,
            } as express.Request;

            sessionAccountMiddleware(request, mockResponse, mockNext);

            expect(request.account).toBe(existingAccount);
            expect(mockNext).toHaveBeenCalledWith();
        });
    });

    describe('when req.user is present and req.account is not', () => {
        it('should attach an account to the request and call next()', () => {
            const request = {
                ...defaultRequest,
                user: defaultSessionUser,
            } as express.Request;

            sessionAccountMiddleware(request, mockResponse, mockNext);

            expect(request.account).toBeDefined();
            expect(mockNext).toHaveBeenCalledWith();
        });
    });

    describe('demo visitor key', () => {
        const SESSION_ID = 'session-id-of-visitor-a';
        const attach = (
            sessionID: string | undefined,
            extra: Partial<express.Request> = {},
        ) => {
            const request = {
                ...defaultRequest,
                ...extra,
                sessionID,
                user: { ...defaultSessionUser },
            } as express.Request;
            sessionAccountMiddleware(request, mockResponse, mockNext);
            assertRegisteredAccount(request.account);
            return {
                onUser: request.user?.demoVisitorKey,
                onAccount: toSessionUser(request.account).demoVisitorKey,
            };
        };

        it('is the SHA-256 hash of the session id in demo mode, never the raw id', () => {
            lightdashConfig.mode = LightdashMode.DEMO;

            const key = attach(SESSION_ID);

            expect(key.onUser).toBe(
                createHash('sha256').update(SESSION_ID).digest('hex'),
            );
            expect(key.onUser).not.toContain(SESSION_ID);
            // Controllers rebuild the user from the account.
            expect(key.onAccount).toBe(key.onUser);
        });

        it('is the same for two requests on one session and differs between sessions', () => {
            lightdashConfig.mode = LightdashMode.DEMO;

            expect(attach(SESSION_ID)).toEqual(attach(SESSION_ID));
            expect(attach(SESSION_ID).onUser).not.toBe(
                attach('session-id-of-visitor-b').onUser,
            );
        });

        it('leaves the user object it was given untouched, so a cached user is never shared between visitors', () => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const cachedUser = { ...defaultSessionUser };
            const request = {
                ...defaultRequest,
                sessionID: SESSION_ID,
                user: cachedUser,
            } as express.Request;

            sessionAccountMiddleware(request, mockResponse, mockNext);

            expect(request.user?.demoVisitorKey).toBeDefined();
            expect(cachedUser).not.toHaveProperty('demoVisitorKey');
        });

        it('ignores a key sent by the client', () => {
            lightdashConfig.mode = LightdashMode.DEMO;
            const forged = createHash('sha256')
                .update('session-id-of-visitor-b')
                .digest('hex');

            const key = attach(SESSION_ID, {
                headers: {
                    'x-lightdash-demo-visitor-key': forged,
                    lightdashdemovisitorkey: forged,
                },
                body: { demoVisitorKey: forged },
                query: { demoVisitorKey: forged },
            });

            expect(key.onUser).toBe(
                createHash('sha256').update(SESSION_ID).digest('hex'),
            );
        });

        it('is not set in demo mode when there is no session', () => {
            lightdashConfig.mode = LightdashMode.DEMO;

            expect(attach(undefined)).toEqual({
                onUser: undefined,
                onAccount: undefined,
            });
        });

        it('is not set outside demo mode', () => {
            expect(attach(SESSION_ID)).toEqual({
                onUser: undefined,
                onAccount: undefined,
            });
        });
    });
});
