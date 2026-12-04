import { getDefaultExplorePrefix, getItemMap } from '@lightdash/common';
import { connectLiveSource } from '../liveSource.mock';
import { getLiveIntegration } from '../registry';
import { buildLiveExplores } from './build';
import { getLiveFieldEditKey, type LiveSourceFieldEdits } from './fields';
import { answerBy, LIVE_SOURCES } from './liveSources.fixtures';
import { getLiveSourceModels } from './source';

/**
 * Locks every live source explore name and field id. Saved charts,
 * dashboard filters and scheduled deliveries store them, so a rename breaks
 * customer content. Update the snapshot only for a deliberate, additive
 * change, never to rename or remove an id. See `getLiveExploreName`.
 */

describe('live source names', () => {
    test.each(LIVE_SOURCES)(
        '$name explore names and field ids never change',
        async ({ name, apiSource, answers }) => {
            const sourceName = getDefaultExplorePrefix(
                apiSource.connector,
                name,
            );
            const metadata = await connectLiveSource(
                getLiveIntegration(apiSource.connector),
                apiSource,
                answerBy(answers),
            ).scan();
            const state = {
                scan: { at: '2026-01-01T00:00:00Z', metadata },
                modelNames: {},
            };
            // Every field in use, so the snapshot holds every id a chart can store
            const everyFieldInUse: LiveSourceFieldEdits = Object.fromEntries(
                getLiveSourceModels(apiSource.connector, state).flatMap(
                    ({ editModel, definition }) =>
                        [...definition.dimensions, ...definition.metrics].map(
                            (field) => [
                                getLiveFieldEditKey(editModel, field.name),
                                { inUse: true, lastEdit: null },
                            ],
                        ),
                ),
            );
            const built = buildLiveExplores({
                connectionUuid: '03386598-7a51-45b2-b1f9-5ef55bd09016',
                sourceName,
                name,
                apiSource,
                state: { ...state, fields: everyFieldInUse, explores: {} },
            });

            expect({
                explores: built.map((explore) => ({
                    name: explore.name,
                    fieldIds: Object.keys(getItemMap(explore)).sort(),
                })),
            }).toMatchSnapshot();
        },
    );
});
