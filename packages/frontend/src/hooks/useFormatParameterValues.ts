import {
    getFormatParameterValues,
    type ParametersValuesMap,
    type ResolvedDateRanges,
} from '@lightdash/common';
import { useMemo } from 'react';

/** Values for format expressions only: never send these back with a query or link. */
export const useFormatParameterValues = (
    parameters: ParametersValuesMap | undefined,
    resolvedDateRanges: ResolvedDateRanges | undefined,
): ParametersValuesMap =>
    useMemo(
        () => getFormatParameterValues(parameters, resolvedDateRanges),
        [parameters, resolvedDateRanges],
    );
