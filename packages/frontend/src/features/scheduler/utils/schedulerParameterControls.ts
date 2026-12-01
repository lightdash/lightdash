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

/** What the delivery sends for a control: its own entry, else a value by parameter name, else its saved value */
export const getDeliveryControlValue = (
    control: DashboardParameterControl,
    { parameters = {}, parameterControlValues = {} }: DeliveryParameterValues,
): ParameterValue | null => {
    if (Object.hasOwn(parameterControlValues, control.id))
        return parameterControlValues[control.id];
    const byNameKey = Object.keys(control.parameters).find((key) =>
        Object.hasOwn(parameters, key),
    );
    return byNameKey === undefined ? control.value : parameters[byNameKey];
};

/** Sets one control's value (undefined: back to its saved one); other controls keep theirs */
export const setDeliveryControlValue = (
    controls: DashboardParameterControl[],
    values: DeliveryParameterValues,
    controlId: string,
    value: ParameterValue | undefined,
): DeliveryParameterValues => {
    const entries: SchedulerParameterControlValues = {
        ...values.parameterControlValues,
    };
    const next =
        value ?? controls.find(({ id }) => id === controlId)?.value ?? null;
    if (next === null) delete entries[controlId];
    else entries[controlId] = next;
    return {
        parameters: values.parameters,
        // Only what differs from what the control sends without it; a removed control's entry stays
        parameterControlValues: keepEntries(entries, (entry, id) => {
            const control = controls.find((saved) => saved.id === id);
            return (
                control === undefined ||
                !isEqual(
                    entry,
                    getDeliveryControlValue(control, {
                        parameters: values.parameters,
                        parameterControlValues: undefined,
                    }),
                )
            );
        }),
    };
};
