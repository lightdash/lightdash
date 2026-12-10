import { type LambdaMicrovms } from '@aws-sdk/client-lambda-microvms';
import { AwsMicrovmControlPlane } from './LambdaMicroVmSandboxProvider';

const runInput = {
    imageIdentifier: 'arn:image',
    executionRoleArn: null,
    ingressNetworkConnectors: ['ingress'],
    egressNetworkConnectors: ['egress'],
    idlePolicy: {
        maxIdleDurationSeconds: 60,
        suspendedDurationSeconds: 60,
        autoResumeEnabled: true,
    },
    maximumDurationInSeconds: 60,
    runHookPayload: null,
};

describe('AwsMicrovmControlPlane', () => {
    describe('runMicrovm', () => {
        const runWith = async (imageVersion: string | null) => {
            const runMicrovm = vi.fn().mockResolvedValue({
                microvmId: 'mvm-1',
                endpoint: 'mvm-1.example',
                state: 'PENDING',
            });
            const controlPlane = new AwsMicrovmControlPlane({
                runMicrovm,
            } as unknown as LambdaMicrovms);
            await controlPlane.runMicrovm({ ...runInput, imageVersion });
            return runMicrovm.mock.calls[0][0];
        };

        it('pins the configured image version', async () => {
            expect(await runWith('7')).toMatchObject({
                imageIdentifier: 'arn:image',
                imageVersion: '7',
            });
        });

        it('leaves the version to AWS when none is configured', async () => {
            expect(await runWith(null)).not.toHaveProperty('imageVersion');
        });
    });

    describe('createAuthToken', () => {
        it('requests a token for the exec agent port only', async () => {
            const createMicrovmAuthToken = vi.fn().mockResolvedValue({
                authToken: { 'X-aws-proxy-auth': 'token' },
            });
            const controlPlane = new AwsMicrovmControlPlane({
                createMicrovmAuthToken,
            } as unknown as LambdaMicrovms);

            await expect(controlPlane.createAuthToken('mvm-1')).resolves.toBe(
                'token',
            );
            expect(createMicrovmAuthToken).toHaveBeenCalledWith(
                expect.objectContaining({
                    microvmIdentifier: 'mvm-1',
                    allowedPorts: [{ port: 8080 }],
                    expirationInMinutes: 15,
                }),
            );
        });
    });
});
