import {
    DimensionType,
    FieldType,
    getAllowedParameterValue,
    getItemId,
    isLightdashParameterOption,
    resolveParameterDefault,
    type FilterableItem,
    type LightdashProjectParameter,
    type ParametersValuesMap,
    type ParameterValue,
} from '@lightdash/common';
import {
    Box,
    Group,
    MultiSelect,
    Select,
    Text,
    type ComboboxItem,
    type ComboboxItemGroup,
} from '@mantine/core';
import { IconPlus, IconRefresh } from '@tabler/icons-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import { formatDisplayValue } from '../../../components/common/Filters/FilterInputs/utils';
import MantineIcon from '../../../components/common/MantineIcon';
import { Z_INDEX_FLOATING } from '../../../components/common/Page/constants';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import {
    MAX_AUTOCOMPLETE_RESULTS,
    useFieldValuesSafely,
} from '../../../hooks/useFieldValues';
import { useProjectQueryTimezone } from '../hooks/useProjectQueryTimezone';
import { getParameterDisplayValue } from '../utils/parameterDisplayValue';
import ParameterDateInput from './ParameterDateInput';
import styles from './ParameterInput.module.css';

type ParameterInputProps = {
    paramKey: string;
    parameter: LightdashProjectParameter;
    value: ParameterValue | null;
    onParameterChange: (paramKey: string, value: ParameterValue | null) => void;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    projectUuid?: string;
    parameterValues?: ParametersValuesMap;
    disabled?: boolean;
    isError?: boolean;
    /** Its `default_from_dimension` lookup returned nothing */
    isDataDefaultUnavailable?: boolean;
    dashboardControl?: {
        label: string;
        unavailableOptions: string;
        refreshOptions: string;
        clearLabel: string;
    };
};

const parameterDimensionMap: Record<string, DimensionType> = {
    string: DimensionType.STRING,
    number: DimensionType.NUMBER,
    date: DimensionType.DATE,
};

const getDimensionType = (paramType: string | undefined): DimensionType => {
    if (!paramType) return DimensionType.STRING;

    return parameterDimensionMap[paramType] || DimensionType.STRING;
};

export const ParameterInput: FC<ParameterInputProps> = ({
    paramKey,
    parameter,
    value: rawValue,
    onParameterChange,
    size,
    projectUuid,
    parameterValues,
    disabled,
    isError,
    isDataDefaultUnavailable = false,
    dashboardControl,
}) => {
    const keepCurrentValue = dashboardControl !== undefined;
    const value = useMemo(
        () =>
            rawValue == null
                ? null
                : keepCurrentValue
                  ? rawValue
                  : getAllowedParameterValue(parameter, rawValue),
        [keepCurrentValue, parameter, rawValue],
    );
    const multiSelectRef = useRef<HTMLInputElement>(null);
    const getUiString = useUiStrings();
    const dataDefaultError =
        value === null && isDataDefaultUnavailable
            ? getUiString('parameters.dataDefaultUnavailable')
            : null;

    const [search, setSearch] = useState('');
    const [isSearchTyped, setIsSearchTyped] = useState(false);
    const [forceRefresh, setForceRefresh] = useState<boolean>(false);

    // Create field for fetching if options_from_dimension exists
    const field: FilterableItem | undefined = useMemo(() => {
        if (parameter.options_from_dimension) {
            return {
                name: parameter.options_from_dimension.dimension,
                table: parameter.options_from_dimension.model,
                fieldType: FieldType.DIMENSION,
                type: getDimensionType(parameter.type),
                label:
                    parameter.label ||
                    parameter.options_from_dimension.dimension,
                tableLabel: parameter.options_from_dimension.model,
                sql: '',
                hidden: false,
            };
        }
        return undefined;
    }, [parameter.options_from_dimension, parameter.label, parameter.type]);

    const fieldId = field ? getItemId(field) : undefined;

    // Only use fetching if we have options_from_dimension and projectUuid
    const shouldFetch = !!(
        parameter.options_from_dimension &&
        projectUuid &&
        field
    );

    // A single-value control shows its value in the input, which the select copies
    // into the search: only what the viewer types is a query
    const fieldValuesSearch =
        keepCurrentValue && !parameter.multiple && !isSearchTyped ? '' : search;

    const fieldValuesResult = useFieldValuesSafely(
        fieldValuesSearch,
        [],
        projectUuid,
        field,
        fieldId,
        undefined,
        true,
        forceRefresh,
        {
            refetchOnMount: 'always',
            enabled: parameter.type !== 'date',
        },
        parameterValues,
    );

    const { results, refreshedAt, refetch } = fieldValuesResult;

    useEffect(() => {
        if (forceRefresh && shouldFetch && refetch) {
            refetch().then().catch(console.error);
            setForceRefresh(false);
        }
    }, [forceRefresh, refetch, shouldFetch]);

    const fetchedResults = useMemo(
        () =>
            shouldFetch && results
                ? results.map(({ value: resultValue }) => resultValue)
                : [],
        [results, shouldFetch],
    );

    const fetchedLabelMap = useMemo(() => {
        const map = new Map<string, string>();
        if (shouldFetch && results) {
            results.forEach(({ value: resultValue, label }) => {
                if (label !== undefined) map.set(resultValue, label);
            });
        }
        return map;
    }, [results, shouldFetch]);

    const timezone = useProjectQueryTimezone();
    const placeholder = useMemo(() => {
        const resolvedDefault = resolveParameterDefault(
            parameter,
            new Date(),
            timezone,
        );
        if (!resolvedDefault) return 'Choose value...';
        const shownDefault =
            parameter.multiple || !Array.isArray(resolvedDefault)
                ? resolvedDefault
                : resolvedDefault[0];
        return `${getParameterDisplayValue(parameter, shownDefault, timezone)} (default)`;
    }, [parameter, timezone]);

    const currentStringValues = useMemo((): string[] => {
        if (parameter.type !== 'string' || value == null) return [];
        return (Array.isArray(value) ? value : [value]).map(String);
    }, [value, parameter.type]);

    const currentNumberValues = useMemo((): number[] => {
        if (parameter.type !== 'number' || value == null) return [];
        return (Array.isArray(value) ? value : [value])
            .map((v) => (typeof v === 'number' ? v : Number(v)))
            .filter((n): n is number => !isNaN(n) && isFinite(n));
    }, [value, parameter.type]);

    const currentDateValues = useMemo((): string[] => {
        if (parameter.type !== 'date' || value == null) return [];
        // Dates are stored as ISO 8601 strings (YYYY-MM-DD)
        // Note: Multiple dates not yet supported, but using array for consistency
        return (Array.isArray(value) ? value : [value]).map(String);
    }, [value, parameter.type]);

    // Use the appropriate array based on parameter type
    const currentValues =
        parameter.type === 'number'
            ? currentNumberValues
            : parameter.type === 'date'
              ? currentDateValues
              : currentStringValues;

    const unavailableOptions = dashboardControl?.unavailableOptions;
    const refreshOptions = dashboardControl?.refreshOptions;

    const optionsData = useMemo(() => {
        const parameterOptions = parameter.options ?? [];

        // Add custom values if allowed
        if (parameter.allow_custom_values) {
            // Filter out current values already covered by fetched results or parameterOptions
            // For labeled options, compare against the option's value field
            const filteredCurrentValues = currentValues.filter(
                (option, index, self) =>
                    self.indexOf(option) === index && // deduplicate within currentValues
                    !fetchedResults.includes(String(option)) &&
                    !parameterOptions.some((opt) =>
                        isLightdashParameterOption(opt)
                            ? String(opt.value) === String(option)
                            : String(opt) === String(option),
                    ),
            );

            return [...parameterOptions, ...filteredCurrentValues];
        }

        // Always return a copy to avoid Redux immutability issues
        return [...parameterOptions];
    }, [
        parameter.options,
        parameter.allow_custom_values,
        currentValues,
        fetchedResults,
    ]);

    // Handler for creating custom values when allow_custom_values is true
    const handleCreateValue = useCallback(
        (newValue: string) => {
            if (!parameter.allow_custom_values || !newValue.trim()) return;

            const trimmedValue = newValue.trim();

            if (parameter.type === 'number') {
                const numValue = Number(trimmedValue);

                if (isNaN(numValue) || !isFinite(numValue)) return;

                if (parameter.multiple) {
                    onParameterChange(paramKey, [
                        ...currentNumberValues,
                        numValue,
                    ]);
                } else {
                    onParameterChange(paramKey, numValue);
                }
            } else if (parameter.type === 'date') {
                // Validate ISO 8601 date format (YYYY-MM-DD)
                const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
                if (!isoDateRegex.test(trimmedValue)) return;

                // Validate that it's an actual valid date
                const date = new Date(trimmedValue);
                if (isNaN(date.getTime())) return;

                // Note: Multiple dates not yet supported
                if (!parameter.multiple) {
                    onParameterChange(paramKey, trimmedValue);
                }
            } else {
                if (parameter.multiple) {
                    onParameterChange(paramKey, [
                        ...currentStringValues,
                        trimmedValue,
                    ]);
                } else {
                    onParameterChange(paramKey, trimmedValue);
                }
            }
        },
        [
            parameter.allow_custom_values,
            parameter.multiple,
            parameter.type,
            currentStringValues,
            currentNumberValues,
            onParameterChange,
            paramKey,
        ],
    );

    const searchedMaxResults =
        shouldFetch && fetchedResults.length >= MAX_AUTOCOMPLETE_RESULTS;

    const selectData = useMemo(() => {
        const baseItems = shouldFetch
            ? optionsData.filter(
                  (option) =>
                      typeof option === 'object' ||
                      (option !== '__refresh__' && option !== '__create__'),
              )
            : optionsData;

        // Static options keep the order they were authored in YAML
        const regularItems = baseItems.map((option) => {
            if (isLightdashParameterOption(option)) {
                return {
                    value: String(option.value),
                    label: option.label,
                };
            }
            return {
                value: String(option),
                label: formatDisplayValue(String(option)),
            };
        });

        const fetchedItems =
            fetchedResults.length > 0
                ? [
                      {
                          group: 'Dimension values',
                          items: [...fetchedResults] // Create a copy to avoid mutating Redux state
                              .sort((a, b) => {
                                  const aLabel = fetchedLabelMap.get(a) ?? a;
                                  const bLabel = fetchedLabelMap.get(b) ?? b;
                                  return aLabel.localeCompare(bLabel);
                              })
                              .map((option) => ({
                                  value: option,
                                  label:
                                      fetchedLabelMap.get(option) ??
                                      formatDisplayValue(option),
                              })),
                      } satisfies ComboboxItemGroup<ComboboxItem>,
                  ]
                : [];

        const resolvedDefault = resolveParameterDefault(
            parameter,
            new Date(),
            timezone,
        );
        const defaultValues =
            resolvedDefault === undefined
                ? []
                : Array.isArray(resolvedDefault)
                  ? resolvedDefault
                  : [resolvedDefault];
        const existingValues = new Set([
            ...regularItems.map((item) => item.value),
            ...fetchedResults,
        ]);
        const defaultItems = [...new Set(defaultValues.map(String))]
            .filter((value) => value !== '' && !existingValues.has(value))
            .map((value) => ({
                value,
                label: `${formatDisplayValue(value)} (default)`,
            }));

        const unlistedItems = [...new Set(currentValues.map(String))]
            .filter(
                (optionValue) =>
                    !existingValues.has(optionValue) &&
                    !defaultItems.some(
                        ({ value: defaultValue }) =>
                            defaultValue === optionValue,
                    ),
            )
            .map((optionValue) => ({
                value: optionValue,
                label: formatDisplayValue(optionValue),
            }));
        const unavailableItems =
            unavailableOptions === undefined ? [] : unlistedItems;
        // A looked-up value past the listed options is still what the select holds
        const dataDefaultItems =
            unavailableOptions === undefined &&
            parameter.default_from_dimension !== undefined
                ? unlistedItems
                : [];

        const specialItems = [];

        // Add create item if search doesn't match existing options and custom values are allowed
        if (
            parameter.allow_custom_values &&
            search &&
            search.trim() &&
            !baseItems.some(
                (option) =>
                    String(option).toLowerCase() === search.toLowerCase(),
            ) &&
            !fetchedResults.some(
                (option) => option.toLowerCase() === search.toLowerCase(),
            )
        ) {
            specialItems.push({
                value: '__create__',
                label: `Add "${search.trim()}"`,
            });
        }

        // Add refresh item for fetched options
        if (shouldFetch) {
            specialItems.push({
                value: '__refresh__',
                label: refreshOptions ?? '__refresh_placeholder__',
            });
        }

        // Past the first results the list is cut, so a value not in it may still exist
        return [
            ...regularItems,
            ...(searchedMaxResults ? unavailableItems : []),
            ...defaultItems,
            ...dataDefaultItems,
            ...fetchedItems,
            ...(!searchedMaxResults &&
            unavailableItems.length > 0 &&
            unavailableOptions !== undefined
                ? [{ group: unavailableOptions, items: unavailableItems }]
                : []),
            ...specialItems,
        ];
    }, [
        fetchedResults,
        fetchedLabelMap,
        shouldFetch,
        optionsData,
        parameter,
        search,
        unavailableOptions,
        currentValues,
        refreshOptions,
        searchedMaxResults,
        timezone,
    ]);

    const renderOption = useCallback(
        ({ option }: { option: { value: string; label: string } }) => {
            if (
                option.value === '__refresh__' &&
                refreshOptions !== undefined
            ) {
                return (
                    <Group
                        gap="xxs"
                        wrap="nowrap"
                        className={styles.refreshItem}
                    >
                        <MantineIcon icon={IconRefresh} size="sm" />
                        <Text
                            size="xs"
                            title={refreshedAt?.toLocaleTimeString()}
                        >
                            {refreshOptions}
                        </Text>
                    </Group>
                );
            }
            if (option.value === '__refresh__' && shouldFetch && refreshedAt) {
                const refreshLabel = `${
                    searchedMaxResults
                        ? `Showing first ${MAX_AUTOCOMPLETE_RESULTS} results. `
                        : ''
                }Options loaded at ${refreshedAt.toLocaleTimeString()} - ↻ Click to refresh`;

                return (
                    <Box fz="xs" className={styles.refreshItem}>
                        {refreshLabel}
                    </Box>
                );
            }
            if (
                option.value === '__create__' &&
                parameter.allow_custom_values
            ) {
                // Extract the query from the label (e.g., 'Add "query"' -> 'query')
                const query = option.label.match(/^Add "(.+)"$/)?.[1] || '';
                return (
                    <Box className={styles.createItem} miw={0} w="100%">
                        <Group gap="xxs" c="blue" fz="inherit" wrap="nowrap">
                            <MantineIcon
                                icon={IconPlus}
                                color="blue"
                                size="sm"
                                className={styles.createIcon}
                            />
                            <Text truncate size="inherit" title={option.label}>
                                Add "{query}"
                            </Text>
                        </Group>
                    </Box>
                );
            }
            return (
                <Text truncate size="inherit" title={option.label}>
                    {option.label}
                </Text>
            );
        },
        [
            shouldFetch,
            refreshedAt,
            searchedMaxResults,
            parameter.allow_custom_values,
            refreshOptions,
        ],
    );

    const handleChange = useCallback(
        (newValues: string | string[] | null) => {
            // Handle refresh item selection - check both single value and array cases
            if (
                newValues === '__refresh__' ||
                (Array.isArray(newValues) && newValues.includes('__refresh__'))
            ) {
                setForceRefresh(true);
                return; // Don't update the actual parameter value
            }

            // Handle create item selection - create new value from search
            if (
                newValues === '__create__' ||
                (Array.isArray(newValues) && newValues.includes('__create__'))
            ) {
                if (search && search.trim()) {
                    handleCreateValue(search.trim());
                    setSearch(''); // Clear search after creation
                }
                return; // Don't update with the __create__ value
            }

            // Convert string values back to appropriate types if needed
            let finalValue: ParameterValue | null = newValues;

            // For number parameters that somehow went through string flow, convert back
            if (parameter.type === 'number' && newValues !== null) {
                if (Array.isArray(newValues)) {
                    // Filter out invalid numbers from the array
                    const validNumbers = newValues
                        .map((v) => Number(v))
                        .filter((num) => !isNaN(num) && isFinite(num));

                    // Only update if we have valid numbers, otherwise keep null
                    finalValue = validNumbers.length > 0 ? validNumbers : null;
                } else {
                    const num = Number(newValues);
                    // For single values, only accept valid numbers
                    if (!isNaN(num) && isFinite(num)) {
                        finalValue = num;
                    } else {
                        // Invalid number input - set to null rather than keeping invalid string
                        finalValue = null;
                    }
                }
            }

            // Handle single value mode constraints
            if (
                !parameter.multiple &&
                finalValue !== null &&
                Array.isArray(finalValue)
            ) {
                finalValue =
                    finalValue.length > 0
                        ? finalValue[finalValue.length - 1]
                        : null;
            }

            onParameterChange(paramKey, finalValue);

            // Close dropdown if single value mode and a value was selected
            if (!parameter.multiple && finalValue && multiSelectRef.current) {
                multiSelectRef.current.blur();
            }
        },
        [
            parameter.multiple,
            parameter.type,
            paramKey,
            onParameterChange,
            search,
            handleCreateValue,
        ],
    );

    // Date parameters use a dedicated input (single value only - multiple dates not yet supported)
    if (parameter.type === 'date' && !parameter.multiple) {
        return (
            <ParameterDateInput
                paramKey={paramKey}
                parameter={parameter}
                currentValue={currentDateValues[0] ?? null}
                onParameterChange={onParameterChange}
                size={size}
                disabled={disabled}
                isError={isError}
                errorMessage={dataDefaultError}
            />
        );
    }

    const clearButtonProps = dashboardControl
        ? {
              'aria-label': dashboardControl.clearLabel,
              'aria-hidden': false,
              tabIndex: 0,
              onClick: () => multiSelectRef.current?.focus(),
          }
        : undefined;

    // Render Select or MultiSelect for non-date types or multiple date selection
    if (parameter.multiple) {
        return (
            <MultiSelect
                ref={multiSelectRef}
                data={selectData}
                value={currentValues.map(String)}
                onChange={handleChange}
                searchValue={
                    shouldFetch || parameter.allow_custom_values
                        ? search
                        : undefined
                }
                onSearchChange={
                    shouldFetch || parameter.allow_custom_values
                        ? setSearch
                        : undefined
                }
                placeholder={currentValues.length > 0 ? undefined : placeholder}
                size={size}
                searchable
                openOnFocus={dashboardControl === undefined ? undefined : false}
                aria-label={dashboardControl?.label}
                clearButtonProps={clearButtonProps}
                clearable
                disabled={disabled}
                error={dataDefaultError ?? isError}
                hidePickedOptions={
                    !selectData.some(
                        (item) =>
                            'group' in item &&
                            item.group === unavailableOptions,
                    )
                }
                maxDropdownHeight={200}
                scrollAreaProps={{
                    type: 'always',
                    scrollbars: 'y',
                    classNames: {
                        root: styles.optionsScrollArea,
                        content: styles.optionsContent,
                    },
                }}
                renderOption={renderOption}
                comboboxProps={{
                    withinPortal: false,
                    zIndex: Z_INDEX_FLOATING,
                    position: 'bottom-start',
                    offset: 5,
                }}
            />
        );
    }

    return (
        <Select
            ref={multiSelectRef}
            data={selectData}
            value={currentValues.length > 0 ? String(currentValues[0]) : null}
            onChange={handleChange}
            onInput={() => setIsSearchTyped(true)}
            onDropdownClose={() => setIsSearchTyped(false)}
            searchValue={
                shouldFetch || parameter.allow_custom_values
                    ? search
                    : undefined
            }
            onSearchChange={
                shouldFetch || parameter.allow_custom_values
                    ? setSearch
                    : undefined
            }
            placeholder={placeholder}
            size={size}
            searchable
            openOnFocus={dashboardControl === undefined ? undefined : false}
            aria-label={dashboardControl?.label}
            clearButtonProps={clearButtonProps}
            clearable
            disabled={disabled}
            error={dataDefaultError ?? isError}
            maxDropdownHeight={200}
            scrollAreaProps={{
                type: 'always',
                scrollbars: 'y',
                classNames: {
                    root: styles.optionsScrollArea,
                    content: styles.optionsContent,
                },
            }}
            renderOption={renderOption}
            comboboxProps={{
                withinPortal: false,
                zIndex: Z_INDEX_FLOATING,
                position: 'bottom-start',
                offset: 5,
            }}
        />
    );
};
