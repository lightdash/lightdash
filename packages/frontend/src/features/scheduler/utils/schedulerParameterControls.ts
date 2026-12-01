import {
    type DashboardParameterControl,
    type ParametersValuesMap,
    type ParameterValue,
    type SchedulerParameterControlValues,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { createContext, useContext } from 'react';

/** A saved parameter control as a delivery lists it */
export type DeliveryParameterControl = {
    control: DashboardParameterControl;
    name: string;
    tileCount: number;
};

/** The dashboard's saved parameter controls; null without them, where a delivery goes by parameter name */
export const DeliveryParameterControlsContext = createContext<
    DeliveryParameterControl[] | null
>(null);
export const useDeliveryParameterControls = () =>
    useContext(DeliveryParameterControlsContext);

export type DeliveryParameterValues = {
    parameters: ParametersValuesMap | undefined;
    parameterControlValues: SchedulerParameterControlValues | undefined;
};

/** The entries to keep; undefined when none are left, as an empty map is not sent */
export const keepEntries = <V>(
    map: Record<string, V>,
    keep: (value: V, key: string) => boolean,
): Record<string, V> | undefined => {
    const kept = Object.entries(map).filter(([key, value]) => keep(value, key));
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
};

/** A new delivery starts from the screen: a changed control goes by its id when the controls are saved, else by parameter name */
export const getDeliveryParameterSeed = ({
    controls,
    areControlsSaved,
    controlPicks,
    parameters,
    shownValues,
}: {
    controls: DashboardParameterControl[] | null;
    areControlsSaved: boolean;
    controlPicks: SchedulerParameterControlValues;
    parameters: ParametersValuesMap;
    shownValues: ParametersValuesMap;
}): DeliveryParameterValues => {
    const picked = (controls ?? []).filter(
        ({ id, value }) =>
            Object.hasOwn(controlPicks, id) &&
            !isEqual(controlPicks[id], value),
    );
    if (areControlsSaved)
        return {
            parameters: keepEntries(parameters, () => true),
            parameterControlValues: keepEntries(controlPicks, (_, id) =>
                picked.some((control) => control.id === id),
            ),
        };
    return {
        parameters: keepEntries(
            {
                ...parameters,
                ...keepEntries(shownValues, (_, key) =>
                    picked.some((control) =>
                        Object.hasOwn(control.parameters, key),
                    ),
                ),
            },
            () => true,
        ),
        parameterControlValues: undefined,
    };
};

/** What the delivery sends for a control: a value by parameter name, else its own entry, else its saved value */
export const getDeliveryControlValue = (
    control: DashboardParameterControl,
    { parameters = {}, parameterControlValues = {} }: DeliveryParameterValues,
): ParameterValue | null => {
    const byNameKey = Object.keys(control.parameters).find((key) =>
        Object.hasOwn(parameters, key),
    );
    if (byNameKey !== undefined) return parameters[byNameKey];
    return Object.hasOwn(parameterControlValues, control.id)
        ? parameterControlValues[control.id]
        : control.value;
};

/**
 * Sets one control's value (undefined: back to its saved one). A value by name
 * on its parameters goes, and the other controls on them keep what they showed.
 */
export const setDeliveryControlValue = (
    controls: DashboardParameterControl[],
    values: DeliveryParameterValues,
    controlId: string,
    value: ParameterValue | null | undefined,
): DeliveryParameterValues => {
    const edited = controls.find(({ id }) => id === controlId);
    if (edited === undefined) return values;
    const entries: SchedulerParameterControlValues = {
        ...values.parameterControlValues,
    };
    controls.forEach((control) => {
        if (
            control.id === controlId ||
            Object.keys(edited.parameters).some((key) =>
                Object.hasOwn(control.parameters, key),
            )
        )
            entries[control.id] =
                control.id !== controlId
                    ? getDeliveryControlValue(control, values)
                    : value === undefined
                      ? control.value
                      : value;
    });
    return {
        parameters: keepEntries(
            values.parameters ?? {},
            (_, key) => !Object.hasOwn(edited.parameters, key),
        ),
        // Only what differs from a control's saved value; a removed control's entry stays
        parameterControlValues: keepEntries(entries, (entry, id) => {
            const control = controls.find((saved) => saved.id === id);
            return control === undefined || !isEqual(entry, control.value);
        }),
    };
};
