import { SearchItemType } from '@lightdash/common';
import Analytics from '@rudderstack/rudder-sdk-node';
import { EventEmitter } from 'events';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { LightdashAnalytics } from '../LightdashAnalytics';
import { EventStreamSink } from './EventStreamSink';
import { eventStreamRegistry } from './registry';

describe('searchEventsStream', () => {
    it('projects search execution and result-open events to search_events while keeping usageSearch out of RudderStack and Prometheus', () => {
        const writer = { push: vi.fn(), flush: vi.fn(), close: vi.fn() };
        const eventEmitter = new EventEmitter();
        const metricEvents: Array<{ properties: Record<string, unknown> }> = [];
        eventEmitter.on('analytics.track.project.search', (payload) =>
            metricEvents.push(payload),
        );
        eventEmitter.on('analytics.track.search.result_opened', (payload) =>
            metricEvents.push(payload),
        );

        const analytics = new LightdashAnalytics({
            lightdashConfig: {
                ...lightdashConfigMock,
                rudder: { writeKey: 'test', dataPlaneUrl: 'notrack' },
                prometheus: {
                    ...lightdashConfigMock.prometheus,
                    enabled: true,
                    eventMetricsEnabled: true,
                },
            },
            writeKey: 'notrack',
            dataPlaneUrl: 'notrack',
            options: { enable: false },
            eventEmitter,
            eventStreamSink: new EventStreamSink(eventStreamRegistry, writer),
        });

        const rudderSpy = vi
            .spyOn(Analytics.prototype, 'track')
            .mockImplementation(() => {});
        try {
            analytics.track({
                event: 'project.search',
                userId: 'user-1',
                properties: {
                    projectId: 'project-1',
                    spacesResultsCount: 0,
                    dashboardsResultsCount: 1,
                    savedChartsResultsCount: 2,
                    sqlChartsResultsCount: 0,
                    tablesResultsCount: 0,
                    fieldsResultsCount: 0,
                    dashboardTabsResultsCount: 0,
                    dataAppsResultsCount: 0,
                    source: 'omnibar',
                    verifiedOnly: false,
                    typeFilter: null,
                    usageSearch: {
                        organizationId: 'org-1',
                        searchSessionId: 'session-1',
                        normalizedQuery: 'monthly arr',
                        resultCount: 3,
                    },
                },
            });

            analytics.track({
                event: 'search.result_opened',
                userId: 'user-1',
                properties: {
                    projectId: 'project-1',
                    source: 'omnibar',
                    resultType: SearchItemType.CHART,
                    resultId: 'chart-1',
                    usageSearch: {
                        organizationId: 'org-1',
                        searchSessionId: 'session-1',
                        normalizedQuery: 'monthly arr',
                        resultCount: 0,
                        resultType: SearchItemType.CHART,
                        resultId: 'chart-1',
                    },
                },
            });

            expect(writer.push).toHaveBeenCalledTimes(2);
            expect(writer.push).toHaveBeenNthCalledWith(
                1,
                'search_events',
                expect.objectContaining({
                    event_name: 'project.search',
                    org_id: 'org-1',
                    user_id: 'user-1',
                    project_id: 'project-1',
                    search_session_id: 'session-1',
                    normalized_query: 'monthly arr',
                    source: 'omnibar',
                    result_count: 3,
                    result_type: null,
                    result_id: null,
                }),
            );
            expect(writer.push).toHaveBeenNthCalledWith(
                2,
                'search_events',
                expect.objectContaining({
                    event_name: 'search.result_opened',
                    org_id: 'org-1',
                    user_id: 'user-1',
                    project_id: 'project-1',
                    search_session_id: 'session-1',
                    normalized_query: 'monthly arr',
                    source: 'omnibar',
                    result_count: null,
                    result_type: SearchItemType.CHART,
                    result_id: 'chart-1',
                }),
            );

            expect(rudderSpy).toHaveBeenCalledTimes(2);
            expect(metricEvents).toHaveLength(2);
            for (const call of rudderSpy.mock.calls) {
                expect(call[0].properties).not.toHaveProperty('usageSearch');
            }
            for (const event of metricEvents) {
                expect(event.properties).not.toHaveProperty('usageSearch');
            }
        } finally {
            rudderSpy.mockRestore();
        }
    });

    it('skips search_events projection when usageSearch metadata is absent', () => {
        const writer = { push: vi.fn(), flush: vi.fn(), close: vi.fn() };
        const sink = new EventStreamSink(eventStreamRegistry, writer);
        sink.handle({
            event: 'project.search',
            userId: 'user-1',
            properties: {
                projectId: 'project-1',
                spacesResultsCount: 0,
                dashboardsResultsCount: 0,
                savedChartsResultsCount: 0,
                sqlChartsResultsCount: 0,
                tablesResultsCount: 0,
                fieldsResultsCount: 0,
                dashboardTabsResultsCount: 0,
                source: 'omnibar',
                verifiedOnly: false,
                typeFilter: null,
            },
        });
        expect(writer.push).not.toHaveBeenCalled();
    });
});
