import { RequestMethod } from '@lightdash/common';
import Logger from '../../logging/logger';
import { DeprecatedRouteUsageFlusher } from './DeprecatedRouteUsageFlusher';
import {
    flushDeprecatedRouteUsage,
    recordDeprecatedRouteCall,
    type DeprecatedRouteCall,
    type DeprecatedRouteUsageIncrement,
} from './deprecatedRouteUsageRecorder';

vi.mock('../../logging/logger', () => ({
    __esModule: true,
    default: { warn: vi.fn(), error: vi.fn() },
}));

const call: DeprecatedRouteCall = {
    organizationUuid: 'org-1',
    method: 'GET',
    routePattern: '/api/v1/old',
    projectUuid: null,
    authType: 'session',
    userUuid: 'user-1',
    personalAccessTokenUuid: null,
    serviceAccountUuid: null,
    oauthClientId: null,
    requestMethod: RequestMethod.WEB_APP,
    credentialLabel: null,
    clientVersion: null,
    userAgent: null,
    deprecatedOn: new Date('2026-01-01T00:00:00Z'),
    removeOn: new Date('2026-04-01T00:00:00Z'),
    replacementHint: null,
};

const record = () =>
    recordDeprecatedRouteCall(call, new Date('2026-12-11T10:00:00Z'));

describe('DeprecatedRouteUsageFlusher', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flushDeprecatedRouteUsage();
    });

    it('writes the recorded calls and leaves the buffer empty', async () => {
        const addUsage = vi.fn(
            async (_: DeprecatedRouteUsageIncrement[]) => {},
        );
        const flusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel: { addUsage },
        });
        record();
        record();

        await flusher.flush();

        expect(addUsage).toHaveBeenCalledTimes(1);
        expect(addUsage.mock.calls[0][0]).toMatchObject([
            { organizationUuid: 'org-1', callCount: 2 },
        ]);
        expect(flushDeprecatedRouteUsage().increments).toEqual([]);
    });

    it('does not touch the database when nothing was recorded', async () => {
        const addUsage = vi.fn(async () => {});
        const flusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel: { addUsage },
        });

        await flusher.flush();

        expect(addUsage).not.toHaveBeenCalled();
    });

    it('keeps the counts for the next flush when the write fails, without rejecting', async () => {
        const addUsage = vi
            .fn<
                (increments: DeprecatedRouteUsageIncrement[]) => Promise<void>
            >()
            .mockRejectedValueOnce(new Error('db down'))
            .mockResolvedValue(undefined);
        const flusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel: { addUsage },
        });
        record();

        await expect(flusher.flush()).resolves.toBeUndefined();
        expect(Logger.warn).toHaveBeenCalledTimes(1);

        record();
        await flusher.flush();

        expect(addUsage.mock.calls[1][0]).toMatchObject([{ callCount: 2 }]);
    });

    it('runs one write at a time', async () => {
        let release: () => void = () => {};
        const addUsage = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    release = resolve;
                }),
        );
        const flusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel: { addUsage },
        });
        record();

        const first = flusher.flush();
        record();
        const second = flusher.flush();
        release();
        await Promise.all([first, second]);

        expect(addUsage).toHaveBeenCalledTimes(1);
    });

    it('writes what is left on stop, including calls recorded during a write in flight', async () => {
        const written: number[] = [];
        let release: () => void = () => {};
        const addUsage = vi
            .fn<
                (increments: DeprecatedRouteUsageIncrement[]) => Promise<void>
            >()
            .mockImplementationOnce(
                (increments) =>
                    new Promise<void>((resolve) => {
                        written.push(increments[0].callCount);
                        release = resolve;
                    }),
            )
            .mockImplementation(async (increments) => {
                written.push(increments[0].callCount);
            });
        const flusher = new DeprecatedRouteUsageFlusher({
            deprecatedRouteUsageModel: { addUsage },
        });
        flusher.start();
        record();
        const inFlight = flusher.flush();
        record();
        record();

        const stopped = flusher.stop();
        release();
        await Promise.all([inFlight, stopped]);

        expect(written).toEqual([1, 2]);
    });
});
