import fetch from 'node-fetch';
import { getConfig } from '../config';
import { LightdashAnalytics } from './analytics';

vi.mock('node-fetch', () => ({ default: vi.fn() }));
vi.mock('../config', () => ({
    getConfig: vi.fn().mockResolvedValue({}),
}));

const sendTelemetry = {
    track: () =>
        LightdashAnalytics.track({
            event: 'stop_preview.missing',
            properties: { name: 'test' },
        }),
    identify: () => LightdashAnalytics.identify({}),
};

describe.each(['track', 'identify'] as const)('%s', (method) => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it.each([
        ['true', undefined],
        [undefined, 'true'],
        ['true', 'false'],
        ['false', 'true'],
    ])(
        'skips identity lookup and the request with CLI=%s and RudderStack=%s',
        async (cli, rudderstack) => {
            vi.stubEnv('LIGHTDASH_CLI_ANALYTICS_DISABLED', cli);
            vi.stubEnv('RUDDERSTACK_ANALYTICS_DISABLED', rudderstack);

            await sendTelemetry[method]();

            expect(getConfig).not.toHaveBeenCalled();
            expect(fetch).not.toHaveBeenCalled();
        },
    );

    it.each([
        [undefined, undefined],
        ['false', 'false'],
    ])(
        'sets a request timeout with CLI=%s and RudderStack=%s',
        async (cli, rudderstack) => {
            vi.stubEnv('LIGHTDASH_CLI_ANALYTICS_DISABLED', cli);
            vi.stubEnv('RUDDERSTACK_ANALYTICS_DISABLED', rudderstack);
            const { signal } = new AbortController();
            const timeout = vi
                .spyOn(AbortSignal, 'timeout')
                .mockReturnValue(signal);

            await sendTelemetry[method]();

            expect(timeout).toHaveBeenCalledWith(2000);
            expect(fetch).toHaveBeenCalledExactlyOnceWith(
                `https://analytics.lightdash.com/v1/${method}`,
                expect.objectContaining({ method: 'POST', signal }),
            );
        },
    );
});
