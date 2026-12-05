import { getDefaultExplorePrefix, type Explore } from '@lightdash/common';
import { buildLiveExplores } from './explores/build';
import {
    getLiveFieldEditKey,
    type LiveSourceFieldEdits,
} from './explores/fields';
import { answerBy, LIVE_SOURCES } from './explores/liveSources.fixtures';
import { getLiveSourceModels } from './explores/source';
import { connectLiveSource } from './liveSource.mock';
import { getLiveIntegration } from './registry';

const CONNECTION_UUID = '5d1b7c4e-2a0f-4b8e-9f3d-6c2e1a7b9d40';

/** The explores of a fixture source after a Refresh, with every field in use. */
export const buildFixtureExplores = async (
    fixture: string,
): Promise<Explore[]> => {
    const source = LIVE_SOURCES.find(({ name }) => name === fixture);
    if (!source) throw new Error(`No ${fixture} fixture`);
    const { connector } = source.apiSource;
    const integration = getLiveIntegration(connector);
    const metadata = integration.catalog.extend
        ? await connectLiveSource(
              integration,
              source.apiSource,
              answerBy(source.answers),
          ).scan()
        : null;
    const scan = metadata ? { at: '2026-01-01T00:00:00Z', metadata } : null;
    const fields: LiveSourceFieldEdits = Object.fromEntries(
        getLiveSourceModels(connector, { scan }).flatMap(
            ({ editModel, definition }) =>
                [...definition.dimensions, ...definition.metrics].map(
                    (each) => [
                        getLiveFieldEditKey(editModel, each.name),
                        { inUse: true, lastEdit: null },
                    ],
                ),
        ),
    );
    return buildLiveExplores({
        connectionUuid: CONNECTION_UUID,
        sourceName: getDefaultExplorePrefix(connector, source.name),
        name: source.name,
        apiSource: source.apiSource,
        state: { scan, fields, explores: {} },
        storedModels: {},
    });
};

export const findExplore = (explores: Explore[], name: string): Explore => {
    const explore = explores.find((each) => each.name === name);
    if (!explore) throw new Error(`No ${name} explore`);
    return explore;
};
