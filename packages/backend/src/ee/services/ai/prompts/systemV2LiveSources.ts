import { LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import type {
    AgentLiveSource,
    AgentUnavailableLiveSource,
} from '../types/aiAgent';
import { xmlBuilder } from '../xmlBuilder';
import {
    UNAVAILABLE_LIVE_SOURCE_REASONS,
    UNAVAILABLE_LIVE_SOURCE_RULES,
} from './liveSourceAvailability';

const getAvailableSection = (liveSources: AgentLiveSource[]): string[] =>
    liveSources.length === 0
        ? []
        : [
              "- A live data source's explore reads its integration live, one request per query. Query it like any other explore: by its fields, with a date filter for the period asked about.",
              '- It answers metrics broken down by dimensions. Funnels, retention and user paths are not available on live data sources yet: say so plainly, and never approximate them from event counts.',
              "- Its explore has only the fields in use, and those are the only fields you can see or query. When a question needs a field the explore lacks, say so and that an admin can add fields from the source's Fields page in project settings. Never guess at fields beyond the explore.",
              "- When several sources could answer, choose by each source's `target` and `hint`. If nothing tells them apart, ask which one the user means.",
              "- If a live query fails or its data looks wrong in a way you can't fix, suggest the user contact a Lightdash admin.",
              '',
              xmlBuilder(
                  'live_data_sources',
                  null,
                  ...liveSources.map(
                      ({ name, connector, exploreNames, target, hint }) =>
                          xmlBuilder('live_data_source', {
                              name,
                              integration:
                                  LIVE_INTEGRATION_CATALOG[connector]
                                      .agentLabel,
                              explores: exploreNames.join(','),
                              target,
                              ...(hint ? { hint } : {}),
                          }),
                  ),
              ).toString(),
          ];

const getUnavailableSection = (
    unavailable: AgentUnavailableLiveSource[],
): string[] =>
    unavailable.length === 0
        ? []
        : [
              ...UNAVAILABLE_LIVE_SOURCE_RULES.map((rule) => `- ${rule}`),
              '',
              xmlBuilder(
                  'unavailable_live_data_sources',
                  null,
                  ...unavailable.map(({ name, connector, reason }) =>
                      xmlBuilder('unavailable_live_data_source', {
                          name,
                          integration:
                              LIVE_INTEGRATION_CATALOG[connector].agentLabel,
                          reason: UNAVAILABLE_LIVE_SOURCE_REASONS[reason],
                      }),
                  ),
              ).toString(),
          ];

export const getLiveSourcesSection = (
    liveSources: AgentLiveSource[],
    unavailable: AgentUnavailableLiveSource[] = [],
): string => {
    if (liveSources.length === 0 && unavailable.length === 0) {
        return '';
    }
    return [
        '## Live data sources',
        '',
        ...[
            getAvailableSection(liveSources),
            getUnavailableSection(unavailable),
        ]
            .filter((lines) => lines.length > 0)
            .flatMap((lines, index) => (index > 0 ? ['', ...lines] : lines)),
    ].join('\n');
};
