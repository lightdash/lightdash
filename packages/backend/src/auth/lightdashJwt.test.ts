import {
    CreateEmbedJwt,
    EMBED_MAX_SOURCE_SPACE_UUIDS,
    EmbedJwt,
    ForbiddenError,
    getEmbedParameterValues,
    isParameterAllowedInEmbed,
    isParameterInteractivityVisible,
    ParameterError,
} from '@lightdash/common';
import { merge } from 'es-toolkit/compat';
import jwt from 'jsonwebtoken';
import { lightdashConfig } from '../config/lightdashConfig';
import Logger from '../logging/logger';
import { EncryptionUtil } from '../utils/EncryptionUtil/EncryptionUtil';
import { decodeLightdashJwt, encodeLightdashJwt } from './lightdashJwt';

// Mock dependencies
vi.mock('@sentry/node', () => ({
    captureException: vi.fn(),
}));

vi.mock('../logging/logger', () => ({
    __esModule: true,
    default: {
        error: vi.fn(),
    },
}));

describe('JwtUtil', () => {
    let encryptionUtil: EncryptionUtil;
    let encodedSecret: Buffer;
    let mockErrorLogger: import('vitest').Mock;

    const mockJwtData: CreateEmbedJwt = {
        content: {
            type: 'dashboard',
            dashboardUuid: 'test-dashboard-uuid',
            isPreview: false,
            canExportCsv: true,
            canExportImages: true,
            canDateZoom: true,
        },
        userAttributes: {
            externalId: 'test-external-id',
        },
        user: {
            email: 'test@example.com',
            externalId: 'test-external-id',
        },
    };

    const createTokenData = (
        contentOverrides: Partial<CreateEmbedJwt['content']>,
    ) =>
        encodeLightdashJwt(
            merge({}, mockJwtData, { content: contentOverrides }),
            encodedSecret,
            '1h',
        );

    beforeEach(() => {
        encryptionUtil = new EncryptionUtil({
            lightdashConfig,
        });
        const secret = 'test-secret';
        encodedSecret = encryptionUtil.encrypt(secret);

        mockErrorLogger = Logger.error as import('vitest').Mock;
        vi.clearAllMocks();
    });

    describe('encodeJwt', () => {
        it('should encode JWT data into a token', () => {
            const token = encodeLightdashJwt(mockJwtData, encodedSecret, '1h');

            expect(token).toBeDefined();
            expect(typeof token).toBe('string');

            // Verify the token can be decoded
            const secret = encryptionUtil.decrypt(encodedSecret);
            const decoded = jwt.verify(token, secret) as EmbedJwt;

            expect(decoded.content).toEqual(mockJwtData.content);
            expect(decoded.userAttributes).toEqual(mockJwtData.userAttributes);
            expect(decoded.user).toEqual(mockJwtData.user);
        });

        it('should use the provided expiresIn parameter', () => {
            const token = encodeLightdashJwt(mockJwtData, encodedSecret, '2h');

            const secret = encryptionUtil.decrypt(encodedSecret);
            const decoded = jwt.verify(token, secret) as EmbedJwt;

            expect(decoded.exp).toBeDefined();
            expect(typeof decoded.exp).toBe('number');
        });
    });

    describe('decodeJwt', () => {
        const actor = {
            serviceAccountUserUuid: '00000000-0000-4000-8000-000000000001',
            writeSpaceUuids: ['00000000-0000-4000-8000-000000000002'],
        };

        it.each<CreateEmbedJwt['content']>([
            { type: 'dashboard', dashboardUuid: 'dashboard' },
            { type: 'chart', contentId: 'chart' },
            { type: 'aiAgent', agentUuid: 'agent' },
            { type: 'metricsCatalog', projectUuid: 'project' },
            { type: 'dataApp', appUuid: 'app' },
            {
                type: 'apiAccess',
                serviceAccountUserUuid: actor.serviceAccountUserUuid,
            },
        ])(
            'normalizes signed $type actor tokens without changing permission mode',
            (content) => {
                const claims = {
                    ...mockJwtData,
                    content,
                    iat: Math.floor(Date.now() / 1000),
                };
                for (const permissionsMode of [
                    undefined,
                    'default',
                    'roles',
                ] as const) {
                    const configuredActor = { ...actor, permissionsMode };
                    const canonical = encodeLightdashJwt(
                        { ...claims, actor: configuredActor },
                        encodedSecret,
                        '1h',
                    );
                    const legacy = encodeLightdashJwt(
                        { ...claims, writeActions: configuredActor },
                        encodedSecret,
                        '1h',
                    );
                    expect(
                        decodeLightdashJwt(canonical, encodedSecret),
                    ).toEqual(decodeLightdashJwt(legacy, encodedSecret));
                }
            },
        );

        it.each([
            { actor, writeActions: actor },
            { actor: { ...actor, scopes: ['view:EmbedCsvExport'] } },
            { actor: { ...actor, permissionsMode: 'invalid' } },
            { actor: { ...actor, serviceAccountUserUuid: 'invalid' } },
        ])('rejects invalid signed actor claims: %j', (extra) => {
            const token = encodeLightdashJwt(
                { ...mockJwtData, ...extra } as unknown as CreateEmbedJwt,
                encodedSecret,
                '1h',
            );
            expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                ForbiddenError,
            );
        });

        it.each(['jwt', 'legacy', 'invalid', '', null, true])(
            'rejects signed dashboard tokens with invalid permission mode %s',
            (permissionsMode) => {
                const token = encodeLightdashJwt(
                    {
                        ...mockJwtData,
                        writeActions: {
                            userUuid: 'actor',
                            spaceUuid: 'space',
                            permissionsMode,
                        },
                    } as unknown as CreateEmbedJwt,
                    encodedSecret,
                    '1h',
                );
                expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                    ForbiddenError,
                );
            },
        );

        it.each(['jwt', 'legacy', 'invalid', '', null, true])(
            'rejects signed AI tokens with invalid permission mode %s',
            (permissionsMode) => {
                const token = encodeLightdashJwt(
                    {
                        ...mockJwtData,
                        content: { type: 'aiAgent', agentUuid: 'agent' },
                        writeActions: {
                            userUuid: 'actor',
                            spaceUuid: 'space',
                            permissionsMode,
                        },
                    } as unknown as CreateEmbedJwt,
                    encodedSecret,
                    '1h',
                );
                expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                    ForbiddenError,
                );
            },
        );

        it('rejects an unknown AI agent activity mode on a signed token', () => {
            const token = encodeLightdashJwt(
                {
                    ...mockJwtData,
                    content: {
                        type: 'aiAgent',
                        agentUuid: 'agent',
                        agentActivity: 'off',
                    },
                } as unknown as CreateEmbedJwt,
                encodedSecret,
                '1h',
            );
            expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                ForbiddenError,
            );
        });

        const sourceSpaceUuid = '3c90c3cc-0d44-4b50-8888-8dd25736052a';

        it.each([
            ['a non-array value', 'not-a-list'],
            ['a non-uuid entry', ['space']],
            [
                'more entries than allowed',
                Array.from(
                    { length: EMBED_MAX_SOURCE_SPACE_UUIDS + 1 },
                    () => sourceSpaceUuid,
                ),
            ],
        ])(
            'rejects signed tokens whose source spaces have %s',
            (_label, sourceSpaceUuids) => {
                const token = encodeLightdashJwt(
                    {
                        ...mockJwtData,
                        writeActions: {
                            userUuid: 'actor',
                            spaceUuid: 'space',
                            sourceSpaceUuids,
                        },
                    } as unknown as CreateEmbedJwt,
                    encodedSecret,
                    '1h',
                );
                expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                    ForbiddenError,
                );
            },
        );

        it('accepts signed tokens with valid source spaces', () => {
            const token = encodeLightdashJwt(
                {
                    ...mockJwtData,
                    writeActions: {
                        userUuid: 'actor',
                        spaceUuid: 'space',
                        sourceSpaceUuids: [sourceSpaceUuid],
                    },
                },
                encodedSecret,
                '1h',
            );
            expect(
                decodeLightdashJwt(token, encodedSecret).writeActions
                    ?.sourceSpaceUuids,
            ).toEqual([sourceSpaceUuid]);
        });

        const writeSpaceUuid = '5f2a6c1e-8b7d-4e3a-9c10-2b6f4d8e1a33';

        it.each([
            ['an empty list', []],
            ['a non-uuid entry', ['space']],
            ['duplicate entries', [writeSpaceUuid, writeSpaceUuid]],
        ])(
            'rejects signed tokens whose write spaces have %s',
            (_label, writeSpaceUuids) => {
                const token = encodeLightdashJwt(
                    {
                        ...mockJwtData,
                        writeActions: { userUuid: 'actor', writeSpaceUuids },
                    },
                    encodedSecret,
                    '1h',
                );
                expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                    ForbiddenError,
                );
            },
        );

        it('rejects signed tokens that set both spaceUuid and writeSpaceUuids', () => {
            const token = encodeLightdashJwt(
                {
                    ...mockJwtData,
                    writeActions: {
                        userUuid: 'actor',
                        spaceUuid: writeSpaceUuid,
                        writeSpaceUuids: [writeSpaceUuid],
                    },
                },
                encodedSecret,
                '1h',
            );
            expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
                ForbiddenError,
            );
        });

        it('accepts signed tokens with valid write spaces', () => {
            const token = encodeLightdashJwt(
                {
                    ...mockJwtData,
                    writeActions: {
                        userUuid: 'actor',
                        writeSpaceUuids: [writeSpaceUuid, sourceSpaceUuid],
                    },
                },
                encodedSecret,
                '1h',
            );
            expect(
                decodeLightdashJwt(token, encodedSecret).writeActions
                    ?.writeSpaceUuids,
            ).toEqual([writeSpaceUuid, sourceSpaceUuid]);
        });

        it('should decode and validate a valid JWT token', () => {
            const token = encodeLightdashJwt(mockJwtData, encodedSecret, '1h');
            const decoded = decodeLightdashJwt(token, encodedSecret);

            expect(decoded.content).toEqual(mockJwtData.content);
            expect(decoded.userAttributes).toEqual(mockJwtData.userAttributes);
            expect(decoded.user).toEqual(mockJwtData.user);
        });

        it('should throw ForbiddenError for expired tokens', async () => {
            const expiredToken = encodeLightdashJwt(
                mockJwtData,
                encodedSecret,
                '0s',
            );

            // Wait a moment to ensure token is expired
            // eslint-disable-next-line no-promise-executor-return
            await new Promise((resolve) => setTimeout(resolve, 100));

            expect.assertions(2);
            try {
                decodeLightdashJwt(expiredToken, encodedSecret);
                throw new Error('Expected ForbiddenError');
            } catch (e) {
                expect(e).toBeInstanceOf(ForbiddenError);
                expect((e as ForbiddenError).message).toBe(
                    'Your embed token has expired.',
                );
            }
        });

        it('should throw ForbiddenError for invalid tokens', () => {
            const invalidToken = 'invalid.token.here';

            expect(() => {
                decodeLightdashJwt(invalidToken, encodedSecret);
            }).toThrow(ForbiddenError);
        });

        it('should handle tokens with dashboard slug content', () => {
            const slugJwtData: CreateEmbedJwt = {
                content: {
                    type: 'dashboard',
                    dashboardSlug: 'test-dashboard-slug',
                    isPreview: false,
                    canExportCsv: true,
                },
                userAttributes: {
                    externalId: 'test-external-id',
                },
            };

            const token = encodeLightdashJwt(slugJwtData, encodedSecret, '1h');
            const decoded = decodeLightdashJwt(token, encodedSecret);

            expect(decoded.content.type).toBe('dashboard');
            expect('dashboardSlug' in decoded.content).toBe(true);
            if ('dashboardSlug' in decoded.content) {
                expect(decoded.content.dashboardSlug).toBe(
                    'test-dashboard-slug',
                );
            }
        });

        it('should handle tokens with missing optional fields', () => {
            const minimalJwtData: CreateEmbedJwt = {
                content: {
                    type: 'dashboard',
                    dashboardUuid: 'test-dashboard-uuid',
                },
            };

            const token = encodeLightdashJwt(
                minimalJwtData,
                encodedSecret,
                '1h',
            );
            const decoded = decodeLightdashJwt(token, encodedSecret);

            expect(decoded.content.type).toBe('dashboard');
            expect('dashboardUuid' in decoded.content).toBe(true);
            if ('dashboardUuid' in decoded.content) {
                expect(decoded.content.dashboardUuid).toBe(
                    'test-dashboard-uuid',
                );
            }
            expect(decoded.userAttributes).toBeUndefined();
            expect(decoded.user).toBeUndefined();
        });

        it('should handle malformed encoded secret', () => {
            const token = encodeLightdashJwt(mockJwtData, encodedSecret, '1h');
            const malformedSecret = 'malformed-secret';

            expect(() => {
                decodeLightdashJwt(token, malformedSecret);
            }).toThrow();
        });
    });

    it('allows null for allowedFilters', () => {
        const token = createTokenData({
            dashboardFiltersInteractivity: {
                allowedFilters: null,
                enabled: false,
            },
        });
        const decoded = decodeLightdashJwt(token, encodedSecret);
        expect(decoded).toBeTruthy();
        expect(mockErrorLogger).not.toHaveBeenCalled();
    });

    const getRules = ({ content }: CreateEmbedJwt) =>
        'parameterInteractivity' in content
            ? content.parameterInteractivity
            : undefined;

    it.each([
        ['allowedParameters', 'region'],
        ['allowedParameters', { region: true }],
        ['hidden', 'yes'],
        ['values', ['region']],
        ['values', { region: { nested: true } }],
    ])('rejects a token whose parameter %s is %j', (field, value) => {
        const token = createTokenData({
            parameterInteractivity: { enabled: true, [field]: value },
        } as unknown as Partial<CreateEmbedJwt['content']>);
        expect(() => decodeLightdashJwt(token, encodedSecret)).toThrow(
            ForbiddenError,
        );
    });

    it('accepts null parameter rules and treats them as absent', () => {
        const token = createTokenData({
            parameterInteractivity: {
                enabled: true,
                allowedParameters: null,
                hidden: null,
                values: null,
            },
        });
        const decoded = decodeLightdashJwt(token, encodedSecret);
        expect(mockErrorLogger).not.toHaveBeenCalled();
        const rules = getRules(decoded);
        expect(isParameterInteractivityVisible(rules)).toBe(true);
        expect(isParameterAllowedInEmbed(rules, 'region')).toBe(true);
        expect(getEmbedParameterValues(rules, { region: 'emea' })).toEqual({
            region: 'emea',
        });
    });

    it('leaves a token without parameter rules unaffected', () => {
        const decoded = decodeLightdashJwt(
            createTokenData({ parameterInteractivity: { enabled: true } }),
            encodedSecret,
        );
        expect(getRules(decoded)).toEqual({
            enabled: true,
        });
        expect(mockErrorLogger).not.toHaveBeenCalled();
    });

    it('only logs a malformed legacy field next to valid parameter rules', () => {
        const token = createTokenData({
            canExportCsv: 'yes',
            parameterInteractivity: {
                enabled: 'true',
                allowedParameters: ['region'],
            },
        } as unknown as Partial<CreateEmbedJwt['content']>);
        const decoded = decodeLightdashJwt(token, encodedSecret);
        expect(getRules(decoded)).toMatchObject({
            allowedParameters: ['region'],
        });
        expect(mockErrorLogger).toHaveBeenCalledTimes(1);
    });

    it('handles invalid payload schema structure gracefully without throwing', () => {
        const secret = encryptionUtil.decrypt(encodedSecret);
        const invalidPayload = { invalid: 'payload' };
        const invalidToken = jwt.sign(invalidPayload, secret, {
            expiresIn: '1h',
        });

        decodeLightdashJwt(invalidToken, encodedSecret);
        expect(mockErrorLogger).toHaveBeenCalledTimes(1);
    });
});
