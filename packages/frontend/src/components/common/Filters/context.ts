import {
    type AndFilterGroup,
    type ApiSourceExplore,
    type FilterableItem,
    type FilterRule,
    type ItemsMap,
    type ParametersValuesMap,
    type WeekDay,
} from '@lightdash/common';
import { createContext } from 'react';

export type DefaultFieldsMap = Record<
    string,
    ItemsMap[string] & { suggestions?: string[] }
>;

export type FilterPopoverProps = {
    withinPortal?: boolean;
    onOpen?: () => void;
    onClose?: () => void;
    /** Opens a value list on focus (default: opens). */
    openListOnFocus?: boolean;
};

export type FiltersContext<T extends DefaultFieldsMap = DefaultFieldsMap> = {
    projectUuid?: string;
    itemsMap: T;
    baseTable?: string;
    startOfWeek?: WeekDay;
    getField: (filterRule: FilterRule) => T[keyof T] | undefined;
    getAutocompleteFilterGroup: (
        filterId: string,
        item: FilterableItem,
    ) => AndFilterGroup | undefined;
    /** The saved chart a dashboard custom dimension's values are searched on. */
    getFieldValuesChartUuid?: (item: FilterableItem) => string | undefined;
    popoverProps?: FilterPopoverProps;
    parameterValues?: ParametersValuesMap;
    metricQueryTimezone?: string;
    /** The live source's rules, so filters offer only what it runs. */
    apiSource?: ApiSourceExplore | null;
};

const Context = createContext<FiltersContext | undefined>(undefined);

export default Context;
