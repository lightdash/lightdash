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
    /** The tiles the control sets, with the parameters each references */
    tileReferences: Record<string, string[]>;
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
    controlPicks: Record<string, ParameterValue | null>;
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
            // A delivery cannot clear a control, so a cleared one keeps its saved value
            parameterControlValues: keepEntries(
                Object.fromEntries(
                    picked.flatMap(({ id }) => {
                        const pick = controlPicks[id];
                        return pick === null ? [] : [[id, pick] as const];
                    }),
                ),
                () => true,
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
 * on its parameters goes; another control on them keeps it as its own value
 * only when it covered every parameter that control sets.
 */
export const setDeliveryControlValue = (
    controls: DashboardParameterControl[],
    values: DeliveryParameterValues,
    controlId: string,
    value: ParameterValue | undefined,
): DeliveryParameterValues => {
    const edited = controls.find(({ id }) => id === controlId);
    if (edited === undefined) return values;
    const byName = values.parameters ?? {};
    const entries: SchedulerParameterControlValues = {
        ...values.parameterControlValues,
    };
    if (value === undefined) delete entries[controlId];
    else entries[controlId] = value;
    controls.forEach((control) => {
        if (control.id === controlId) return;
        const keys = Object.keys(control.parameters);
        if (
            keys.some(
                (key) =>
                    Object.hasOwn(edited.parameters, key) &&
                    Object.hasOwn(byName, key),
            ) &&
            keys.every(
                (key) =>
                    Object.hasOwn(byName, key) &&
                    isEqual(byName[key], byName[keys[0]]),
            )
        )
            entries[control.id] = byName[keys[0]];
    });
    return {
        parameters: keepEntries(
            byName,
            (_, key) => !Object.hasOwn(edited.parameters, key),
        ),
        // Only what differs from a control's saved value; a removed control's entry stays
        parameterControlValues: keepEntries(entries, (entry, id) => {
            const control = controls.find((saved) => saved.id === id);
            return control === undefined || !isEqual(entry, control.value);
        }),
    };
};
