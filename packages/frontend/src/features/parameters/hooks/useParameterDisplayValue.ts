import {
    type LightdashProjectParameter,
    type ParameterValue,
} from '@lightdash/common';
import { useCallback } from 'react';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import { getParameterDisplayValue } from '../utils/parameterDisplayValue';
import { useProjectQueryTimezone } from './useProjectQueryTimezone';
import { useProjectStartOfWeek } from './useProjectStartOfWeek';

/** `getParameterDisplayValue` with the project's timezone, week start and the embed's strings */
export const useParameterDisplayValue = () => {
    const timezone = useProjectQueryTimezone();
    const startOfWeek = useProjectStartOfWeek();
    const getUiString = useUiStrings();
    return useCallback(
        (parameter: LightdashProjectParameter, value: ParameterValue | null) =>
            getParameterDisplayValue(parameter, value, timezone, {
                startOfWeek,
                getUiString,
            }),
        [timezone, startOfWeek, getUiString],
    );
};
