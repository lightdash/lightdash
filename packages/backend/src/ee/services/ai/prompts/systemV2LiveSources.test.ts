import { ApiConnectorType } from '@lightdash/common';
import { getLiveSourcesSection } from './systemV2LiveSources';

describe('getLiveSourcesSection', () => {
    it('says nothing when the project has no live data sources', () => {
        expect(getLiveSourcesSection([])).toBe('');
    });

    it('lists the sources, declines funnels and sends field changes to an admin', () => {
        const section = getLiveSourcesSection([
            {
                connectionUuid: 'conn-1',
                name: 'Product analytics',
                connector: ApiConnectorType.POSTHOG,
                exploreNames: ['posthog_events'],
                target: 'PostHog project 303731, EU region',
                hint: null,
            },
        ]);

        expect(section).toContain(
            'Funnels, retention and user paths are not available',
        );
        expect(section).toContain('name="Product analytics"');
        expect(section).toContain('integration="PostHog"');
        expect(section).toContain('an admin can add fields');
        expect(section).not.toContain('conn-1');
    });

    it("names each source's explores, target and hint, keeping the sources apart", () => {
        expect(
            getLiveSourcesSection([
                {
                    connectionUuid: 'conn-1',
                    name: 'Search Console',
                    connector: ApiConnectorType.SEARCH_CONSOLE,
                    exploreNames: ['search_console_performance'],
                    target: 'Search Console site https://example.de/',
                    hint: 'German storefront',
                },
                {
                    connectionUuid: 'conn-2',
                    name: 'Search Console 2',
                    connector: ApiConnectorType.SEARCH_CONSOLE,
                    exploreNames: ['search_console_2_performance'],
                    target: 'Search Console site https://example.fr/',
                    hint: null,
                },
            ]),
        ).toMatchSnapshot();
    });

    describe('connected sources the agent cannot use', () => {
        const amplitude = {
            name: 'Product events',
            connector: ApiConnectorType.AMPLITUDE,
        };

        it('lists them with the reason and sends the user to an admin', () => {
            const section = getLiveSourcesSection(
                [],
                [{ ...amplitude, reason: 'no_access' }],
            );

            expect(section).toContain('## Live data sources');
            expect(section).toContain(
                '<unavailable_live_data_source name="Product events" integration="Amplitude"',
            );
            expect(section).toContain(
                'has no access to the data of this source',
            );
            expect(section).toContain('contact a Lightdash admin');
            expect(section).toContain('Never query them');
        });

        it('mentions agent tags as a cause', () => {
            const section = getLiveSourcesSection(
                [],
                [{ ...amplitude, reason: 'agent_tags' }],
            );

            expect(section).toContain(
                'The tags on this agent do not match the source',
            );
            expect(section).toContain(
                'it only uses the sources that share one of them',
            );
        });

        it('keeps the usable sources alongside the closed ones', () => {
            const section = getLiveSourcesSection(
                [
                    {
                        connectionUuid: 'conn-1',
                        name: 'CRM',
                        connector: ApiConnectorType.HUBSPOT,
                        exploreNames: ['hubspot_deals'],
                        target: 'HubSpot portal',
                        hint: null,
                    },
                ],
                [{ ...amplitude, reason: 'unverified_user' }],
            );

            expect(section).toContain('<live_data_source name="CRM"');
            expect(section).toContain(
                '<unavailable_live_data_source name="Product events"',
            );
            expect(section).toContain('AI Agents OAuth requirement');
        });
    });
});
