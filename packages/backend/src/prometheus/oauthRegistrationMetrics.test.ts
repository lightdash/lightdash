import http from 'node:http';
import prometheus from 'prom-client';
import { lightdashConfigMock } from '../config/lightdashConfig.mock';
import {
    oauthDynamicApprovalResources,
    oauthDynamicApprovalTime,
    oauthDynamicFirstApprovals,
} from './oauthRegistrationMetrics';
import PrometheusMetrics from './PrometheusMetrics';

const histogramValue = async (resource: string, metricName: string) =>
    (await oauthDynamicApprovalTime.get()).values.find(
        (sample) =>
            sample.metricName === metricName &&
            sample.labels.resource === resource,
    )?.value;

describe('oauth dynamic approval metrics', () => {
    beforeEach(() => {
        prometheus.register.clear();
        oauthDynamicFirstApprovals.reset();
        oauthDynamicApprovalTime.reset();
        vi.spyOn(http.Server.prototype, 'listen').mockImplementation(
            function mockListen(this: http.Server) {
                return this;
            },
        );
    });

    afterEach(() => {
        prometheus.register.clear();
        oauthDynamicFirstApprovals.reset();
        oauthDynamicApprovalTime.reset();
        vi.restoreAllMocks();
    });

    it('exports zero series for every resource before any approval, then counts one', async () => {
        const metrics = new PrometheusMetrics({
            ...lightdashConfigMock.prometheus,
            enabled: true,
        });
        metrics.start();

        expect(
            prometheus.register.getSingleMetric(
                'lightdash_oauth_dynamic_first_approvals_total',
            ),
        ).toBe(oauthDynamicFirstApprovals);
        expect(
            prometheus.register.getSingleMetric(
                'lightdash_oauth_dynamic_registration_to_approval_seconds',
            ),
        ).toBe(oauthDynamicApprovalTime);

        expect((await oauthDynamicFirstApprovals.get()).values).toEqual(
            oauthDynamicApprovalResources.map((resource) => ({
                labels: { resource },
                value: 0,
            })),
        );
        const zeroHistogramValues = await Promise.all(
            oauthDynamicApprovalResources.flatMap((resource) => [
                histogramValue(
                    resource,
                    'lightdash_oauth_dynamic_registration_to_approval_seconds_count',
                ),
                histogramValue(
                    resource,
                    'lightdash_oauth_dynamic_registration_to_approval_seconds_sum',
                ),
            ]),
        );
        expect(zeroHistogramValues).toEqual([0, 0, 0, 0]);

        oauthDynamicFirstApprovals.inc({ resource: 'mcp' });
        oauthDynamicApprovalTime.observe({ resource: 'mcp' }, 20);

        expect((await oauthDynamicFirstApprovals.get()).values).toEqual([
            { labels: { resource: 'mcp' }, value: 1 },
            { labels: { resource: 'other' }, value: 0 },
        ]);
        expect(
            await Promise.all([
                histogramValue(
                    'mcp',
                    'lightdash_oauth_dynamic_registration_to_approval_seconds_count',
                ),
                histogramValue(
                    'other',
                    'lightdash_oauth_dynamic_registration_to_approval_seconds_count',
                ),
            ]),
        ).toEqual([1, 0]);

        await metrics.stop();
    });
});
