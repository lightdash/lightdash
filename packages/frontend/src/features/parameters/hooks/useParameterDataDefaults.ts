import {
    assertUnreachable,
    DimensionType,
    formatDate,
    getAllowedParameterValue,
    getItemId,
    isParameterAllowedInEmbed,
    TimeFrames,
    type LightdashProjectParameter,
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { useQueries } from '@tanstack/react-query';
import { isEqual, omit } from 'es-toolkit/compat';
import { useMemo, useState } from 'react';
import useEmbed from '../../../ee/providers/Embed/useEmbed';
import {
    getFieldValueAggregateAsync,
    type FieldValueAggregateResult,
} from '../../../hooks/useFieldValues';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import {
    hasParameterValue,
    type ParameterDataDefault,
    type ParameterDataDefaults,
} from '../utils/parameterDataDefaults';
import { useLoadedProjectQueryTimezone } from './useProjectQueryTimezone';

const toParameterValue = (
    definition: LightdashProjectParameter,
    { value, type }: FieldValueAggregateResult,
    timezone: string,
): ParameterValue | null => {
    switch (definition.type) {
        case 'date': {
            // A timestamp is an instant: the date it falls on is the project timezone's
            const date =
                type === DimensionType.TIMESTAMP
                    ? formatDate(
                          value as string,
                          TimeFrames.DAY,
                          false,
                          timezone,
                      )
                    : formatDate(value as string, TimeFrames.DAY, true);
            return date === 'NaT' ? null : date;
        }
        case 'number':
            return Number.isFinite(Number(value)) ? Number(value) : null;
        case 'string':
        case undefined:
            return String(value);
        default:
            return assertUnreachable(definition.type, 'Unknown parameter type');
    }
};

/**
 * Looks up the value of each parameter with `default_from_dimension`, as a
 * field value search with an aggregate. The other parameters' values go with
 * it, so a source whose SQL uses one compiles.
 */
export const useParameterDataDefaults = ({
    projectUuid,
    definitions,
    values,
    skipValued,
}: {
    projectUuid: string | undefined;
    definitions: ParameterDefinitions | undefined;
    values: ParametersValuesMap;
    /** Where one value serves the whole surface, a parameter that has one needs no lookup */
    skipValued: boolean;
}): ParameterDataDefaults => {
    const lightdashApi = useLightdashApi();
    const { embedToken, content: embedContent } = useEmbed();
    // The server drops an embed viewer's value for a parameter they may not change
    const embedInteractivity =
        embedContent?.type === 'dashboard'
            ? embedContent.parameterInteractivity
            : null;
    const lookups = useMemo(
        () =>
            Object.entries(definitions ?? {}).flatMap(([key, definition]) => {
                const source = definition.default_from_dimension;
                return source === undefined ||
                    (skipValued && hasParameterValue(values[key])) ||
                    (embedInteractivity !== null &&
                        !isParameterAllowedInEmbed(embedInteractivity, key))
                    ? []
                    : [{ key, definition, source }];
            }),
        [definitions, values, skipValued, embedInteractivity],
    );
    const timezone = useLoadedProjectQueryTimezone(lookups.length > 0);
    const results = useQueries({
        queries: lookups.map(({ key, source }) => {
            const otherValues = omit(values, key);
            return {
                queryKey: [
                    'parameterDataDefault',
                    projectUuid,
                    // A new embed token may see other rows
                    embedToken,
                    source.model,
                    source.dimension,
                    source.aggregate,
                    otherValues,
                ],
                queryFn: () =>
                    getFieldValueAggregateAsync(
                        lightdashApi,
                        projectUuid!,
                        source.model,
                        getItemId({
                            table: source.model,
                            name: source.dimension,
                        }),
                        source.aggregate,
                        otherValues,
                    ),
                enabled: !!projectUuid,
                // A refusal is an answer: show it instead of retrying
                retry: false,
            };
        }),
    });
    const next = Object.fromEntries(
        lookups.map(
            ({ key, definition }, index): [string, ParameterDataDefault] => {
                const { data, isError, isSuccess } = results[index];
                if (isError) return [key, { status: 'unavailable' }];
                if (!isSuccess) return [key, { status: 'loading' }];
                if (data === null) return [key, { status: 'unavailable' }];
                // The day a timestamp falls on is not known before the timezone is
                if (
                    timezone === undefined &&
                    definition.type === 'date' &&
                    data.type === DimensionType.TIMESTAMP
                )
                    return [key, { status: 'loading' }];
                const value = toParameterValue(
                    definition,
                    data,
                    timezone ?? 'UTC',
                );
                // A value outside the fixed options never reaches a query
                return [
                    key,
                    value === null ||
                    getAllowedParameterValue(definition, value) === null
                        ? { status: 'unavailable' }
                        : { status: 'ready', value },
                ];
            },
        ),
    );
    // Same content keeps its identity, so consumers don't rerun on every render
    const [stable, setStable] = useState(next);
    if (!isEqual(stable, next)) setStable(next);
    return isEqual(stable, next) ? stable : next;
};
