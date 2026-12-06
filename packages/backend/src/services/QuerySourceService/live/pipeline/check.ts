import {
    getItemMap,
    isMetric,
    ParameterError,
    UnexpectedServerError,
    type Explore,
    type LiveSourceErrorData,
} from '@lightdash/common';
import { getLiveExplore } from '../explores/definition';
import { runLivePipeline } from './pipeline';
import { planLiveQuery } from './plan';

const isCustomSqlRefusal = (error: unknown) =>
    error instanceof ParameterError &&
    (error.data as Partial<LiveSourceErrorData> | undefined)
        ?.liveSourceErrorCode === 'live_source.refused.custom_sql';

/**
 * Checks that DuckDB can run every custom field of `explore`: each is
 * planned alone and its local step runs over empty fetches, so SQL that
 * can't run refuses when the YAML is saved, naming the field, instead of
 * when a chart reads it. Other refusals belong to the query, not the YAML.
 */
export const checkLiveLocalSql = async (explore: Explore): Promise<void> => {
    const { fields } = getLiveExplore(explore);
    const itemsMap = getItemMap(explore);
    const custom = Object.keys(fields).filter(
        (fieldId) => fields[fieldId].local !== undefined && itemsMap[fieldId],
    );
    await custom.reduce(async (previous, fieldId) => {
        await previous;
        const metric = isMetric(itemsMap[fieldId]);
        const run = async () => {
            const pipeline = planLiveQuery({
                explore,
                metricQuery: {
                    exploreName: explore.name,
                    dimensions: metric ? [] : [fieldId],
                    metrics: metric ? [fieldId] : [],
                    filters: {},
                    sorts: [],
                    limit: 1,
                    tableCalculations: [],
                },
                timezone: 'UTC',
                now: new Date(),
            });
            await runLivePipeline({
                pipeline,
                resultsByNodeId: Object.fromEntries(
                    pipeline.fetches.map(({ query }) => [
                        query.nodeId,
                        {
                            columns: [],
                            rows: [],
                            hasMoreRows: false,
                            bytesRead: null,
                        },
                    ]),
                ),
                // Empty fetches have no keys for a dependent fetch to read
                runFetch: () =>
                    Promise.reject(
                        new UnexpectedServerError(
                            'Checking custom SQL never calls the vendor',
                        ),
                    ),
                fields: itemsMap,
                label: explore.label,
                maxRows: Number.MAX_SAFE_INTEGER,
            });
        };
        await run().catch((error: unknown) => {
            if (isCustomSqlRefusal(error)) throw error;
        });
    }, Promise.resolve());
};
