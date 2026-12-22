import { type LambdaMicrovms } from '@aws-sdk/client-lambda-microvms';
import { AwsMicrovmControlPlane } from './LambdaMicroVmSandboxProvider';

describe('AwsMicrovmControlPlane', () => {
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
