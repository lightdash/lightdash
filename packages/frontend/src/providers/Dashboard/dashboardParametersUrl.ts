import {
    isValidParameterValueForDefinition,
    type DashboardParameterControl,
    type DashboardParameters,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';

const isDateRangeValue = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    isValidParameterValueForDefinition(
        { label: '', type: 'date_range' },
        value,
    );

const isParameterValue = (value: unknown): value is ParameterValue => {
    if (isDateRangeValue(value)) return true;
    if (typeof value === 'string') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (!Array.isArray(value)) return false;

    return (
        value.every((item) => typeof item === 'string') ||
        value.every((item) => typeof item === 'number' && Number.isFinite(item))
    );
};

export const parseDashboardParametersUrl = (
    value: string | null,
): ParametersValuesMap | null => {
    if (value === null) return null;

    const parsed: unknown = JSON.parse(value);
    if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed) ||
        !Object.values(parsed).every(isParameterValue)
    ) {
        throw new Error('Invalid dashboard parameters URL value');
    }

    return parsed as ParametersValuesMap;
};

export const toDashboardParameters = (
    values: ParametersValuesMap,
): DashboardParameters =>
    Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
            key,
            { parameterName: key, value },
        ]),
    );

export const reconcileDashboardParameters = (
    currentParameters: DashboardParameters,
    savedParameters: DashboardParameters,
    isEditMode: boolean,
): DashboardParameters =>
    isEditMode ? savedParameters : { ...savedParameters, ...currentParameters };

export const getDashboardParameterOverrides = (
    values: ParametersValuesMap,
    savedParameters: DashboardParameters,
): ParametersValuesMap =>
    Object.fromEntries(
        Object.entries(values).filter(
            ([key, value]) => !isEqual(savedParameters[key]?.value, value),
        ),
    );

/** With controls, a pick is an explicit choice even when it equals the first control's value */
export const getPickedParameterOverrides = (
    picks: Record<string, ParameterValue | null>,
): ParametersValuesMap =>
    Object.fromEntries(
        Object.entries(picks).filter(
            (entry): entry is [string, ParameterValue] => entry[1] !== null,
        ),
    );

const CONTROL_PICK_PARAM_PREFIX = 'parameter.';

export const isParameterControlPickParam = (key: string): boolean =>
    key.startsWith(CONTROL_PICK_PARAM_PREFIX);

/** A viewer's picks by control id, from the `parameter.<controlId>` keys; a bad value is ignored */
export const parseParameterControlPicksUrl = (
    searchParams: URLSearchParams,
): Record<string, ParameterValue | null> =>
    // fromEntries defines own keys, so `parameter.__proto__` never sets the prototype
    Object.fromEntries(
        [...searchParams].flatMap(
            ([key, value]): [string, ParameterValue | null][] => {
                if (!isParameterControlPickParam(key)) return [];
                try {
                    const parsed: unknown = JSON.parse(value);
                    return parsed === null || isParameterValue(parsed)
                        ? [
                              [
                                  key.slice(CONTROL_PICK_PARAM_PREFIX.length),
                                  parsed,
                              ],
                          ]
                        : [];
                } catch {
                    // Not JSON: ignored
                    return [];
                }
            },
        ),
    );

// Each key's value without the pick: one given by name, else the control's own
const getValuesWithoutPick = (
    control: DashboardParameterControl,
    namedValues: ParametersValuesMap,
): Array<ParameterValue | null> => {
    const keys = Object.keys(control.parameters);
    return keys.length === 0
        ? [control.value]
        : keys.map((key) =>
              Object.hasOwn(namedValues, key)
                  ? namedValues[key]
                  : control.value,
          );
};

// A pick equal to every key's value without it is omitted, so unchanged dashboards keep clean URLs
const getChangedControlPicks = (
    controls: DashboardParameterControl[],
    controlPicks: Record<string, ParameterValue | null>,
    namedValues: ParametersValuesMap,
): Array<[DashboardParameterControl, ParameterValue | null]> =>
    controls.flatMap(
        (control): Array<[DashboardParameterControl, ParameterValue | null]> =>
            Object.hasOwn(controlPicks, control.id) &&
            !getValuesWithoutPick(control, namedValues).every((value) =>
                isEqual(controlPicks[control.id], value),
            )
                ? [[control, controlPicks[control.id]]]
                : [],
    );

/** Saved controls: each viewer pick under its own `parameter.<controlId>` key */
export const getParameterControlPickParams = (
    controls: DashboardParameterControl[],
    controlPicks: Record<string, ParameterValue | null>,
    namedValues: ParametersValuesMap = {},
): Record<string, string> =>
    Object.fromEntries(
        getChangedControlPicks(controls, controlPicks, namedValues).map(
            ([control, value]) => [
                `${CONTROL_PICK_PARAM_PREFIX}${control.id}`,
                JSON.stringify(value),
            ],
        ),
    );

/** Controls filled from the tiles get new ids on each load, so their picks go by parameter name */
export const getParameterControlPickOverrides = (
    controls: DashboardParameterControl[],
    controlPicks: Record<string, ParameterValue | null>,
    namedValues: ParametersValuesMap = {},
): ParametersValuesMap =>
    Object.fromEntries(
        getChangedControlPicks(controls, controlPicks, namedValues).flatMap(
            ([control, value]) =>
                value === null
                    ? []
                    : Object.keys(control.parameters).map(
                          (key): [string, ParameterValue] => [key, value],
                      ),
        ),
    );
