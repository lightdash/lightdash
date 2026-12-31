import {
    AlreadyExistsError,
    InviteEmailsNotSentError,
    UnclaimedOrganizationExistsError,
} from '@lightdash/common';
import express, {
    type ErrorRequestHandler,
    type RequestHandler,
} from 'express';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import type { LightdashConfig } from '../../config/parseConfig';
import { errorHandler } from '../../errors';
import { RegisterRoutes } from '../../generated/routes';
import { ProvisioningService } from '../../services/ProvisioningService/ProvisioningService';
import { type ServiceRepository } from '../../services/ServiceRepository';

const send = (service: ProvisioningService, body: unknown) => {
    const app = express();
    app.use((request, _response, next) => {
        request.services = {
            getProvisioningService: () => service,
        } as unknown as ServiceRepository;
        next();
    });
    RegisterRoutes(app);
    const errors: ErrorRequestHandler = (error, _request, response, _next) => {
        const { statusCode, name, message, data } = errorHandler(error);
        response.status(statusCode).json({
            status: 'error',
            error: { statusCode, name, message, data },
        });
    };
    app.use(errors);
    return new Promise<{ status: number; body: unknown }>((resolve) => {
        const request = new IncomingMessage(new Socket());
        request.method = 'POST';
        request.url = '/api/v2/provisioning/organizations';
        Object.assign(request, { body });
        const response = new ServerResponse(request);
        // Read at the socket end, so the body is what a caller would parse.
        const capture: RequestHandler = (_request, res, next) => {
            res.end = ((chunk: unknown) => {
                resolve({
                    status: res.statusCode,
                    body: JSON.parse(String(chunk)),
                });
                return res;
            }) as typeof res.end;
            next();
        };
        const dispatch = express();
        dispatch.use(capture);
        dispatch.use(app);
        dispatch(request, response);
    });
};

// Every case here is refused before any model is touched.
const call = (
    trustedProvisioner: LightdashConfig['auth']['trustedProvisioner'],
    body: unknown,
) =>
    send(
        new ProvisioningService({
            lightdashConfig: {
                ...lightdashConfigMock,
                allowMultiOrgs: false,
                auth: { ...lightdashConfigMock.auth, trustedProvisioner },
            },
        } as ConstructorParameters<typeof ProvisioningService>[0]),
        body,
    );

const stubbed = (
    provisionInvitedOrganization: ProvisioningService['provisionInvitedOrganization'],
) => ({ provisionInvitedOrganization }) as unknown as ProvisioningService;

const ENABLED: LightdashConfig['auth']['trustedProvisioner'] = {
    issuer: 'https://issuer.example.com',
    audience: 'https://app.example.com',
    subjects: ['1'],
    ownerEmailDomain: null,
    adminEmailDomains: { type: 'any' },
};
const BODY = { organizationName: 'Acme', adminEmails: ['ada@acme.com'] };

describe('POST /api/v2/provisioning/organizations', () => {
    it('answers 422 to a wrong body before asking for a token', async () => {
        await expect(
            call(ENABLED, { organizationName: 'Acme' }),
        ).resolves.toMatchObject({ status: 422 });
    });

    it('answers 401 without a token', async () => {
        await expect(call(ENABLED, BODY)).resolves.toMatchObject({
            status: 401,
        });
    });

    it.each([
        ['no trusted provisioner', null],
        [
            'no admin domain setting',
            {
                ...ENABLED,
                ownerEmailDomain: 'demo.example.com',
                adminEmailDomains: null,
            },
        ],
    ])('answers 404 with %s', async (_name, trustedProvisioner) => {
        await expect(call(trustedProvisioner, BODY)).resolves.toMatchObject({
            status: 404,
        });
    });

    it('answers 201 with the admins', async () => {
        const admin = { email: 'ada@acme.com', userUuid: 'user-1' };
        const service = stubbed(async () => ({
            organizationUuid: 'org-1',
            replacedOrganizationUuid: 'org-0',
            admins: [
                {
                    ...admin,
                    status: 'invited',
                    inviteExpiresAt: new Date('2027-01-02T03:04:05.000Z'),
                    inviteEmailSent: true,
                },
                {
                    ...admin,
                    status: 'joined',
                    inviteExpiresAt: null,
                    inviteEmailSent: false,
                },
            ],
        }));

        await expect(send(service, BODY)).resolves.toStrictEqual({
            status: 201,
            body: {
                status: 'ok',
                results: {
                    organizationUuid: 'org-1',
                    replacedOrganizationUuid: 'org-0',
                    admins: [
                        {
                            ...admin,
                            status: 'invited',
                            inviteExpiresAt: '2027-01-02T03:04:05.000Z',
                            inviteEmailSent: true,
                        },
                        {
                            ...admin,
                            status: 'joined',
                            inviteExpiresAt: null,
                            inviteEmailSent: false,
                        },
                    ],
                },
            },
        });
    });

    it('answers 409 describing the unclaimed organization', async () => {
        const service = stubbed(async () => {
            throw new UnclaimedOrganizationExistsError(
                'org-0',
                new Date('2027-01-02T03:04:05.000Z'),
            );
        });

        await expect(send(service, BODY)).resolves.toMatchObject({
            status: 409,
            body: {
                error: {
                    name: 'UnclaimedOrganizationExistsError',
                    data: {
                        organizationUuid: 'org-0',
                        organizationCreatedAt: '2027-01-02T03:04:05.000Z',
                    },
                },
            },
        });
    });

    it.each([
        [409, new AlreadyExistsError('taken')],
        [502, new InviteEmailsNotSentError()],
    ])('answers %i with the error name', async (status, error) => {
        const service = stubbed(async () => {
            throw error;
        });

        await expect(send(service, BODY)).resolves.toMatchObject({
            status,
            body: { status: 'error', error: { name: error.name } },
        });
    });
});
