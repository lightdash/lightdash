import {
    interpolateUiString,
    isDimension,
    isFilterAutocompleteManualOnly,
    type FilterableItem,
    type UiStringKey,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Center,
    Group,
    Highlight,
    HoverCard,
    Loader,
    Pill,
    Stack,
    Text,
    TextInput,
    Tooltip,
    type ComboboxProps,
    type PillsInputProps,
} from '@mantine/core';
import { useDisclosure, useHover } from '@mantine/hooks';
import {
    IconAlertCircle,
    IconListDetails,
    IconPlus,
    IconRefresh,
} from '@tabler/icons-react';
import { uniq } from 'es-toolkit/compat';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FC,
} from 'react';
import { useUiStrings } from '../../../../ee/providers/Embed/useUiStrings';
import {
    classifyFieldValueSearchError,
    type FieldValueSearchErrorKind,
} from '../../../../hooks/fieldValueSearchError';
import {
    MAX_AUTOCOMPLETE_RESULTS,
    useFieldValues,
} from '../../../../hooks/useFieldValues';
import MantineIcon from '../../MantineIcon';
import { MultiSelectCombobox } from '../../MultiSelectCombobox/MultiSelectCombobox';
import useFiltersContext from '../useFiltersContext';
import classes from './FilterStringAutoComplete.module.css';
import {
    computeDisplayValues,
    computeHiddenCount,
    isValueSelected,
    mergeWithHiddenValues,
    MORE_VALUES_TOKEN,
    NULL_VALUE_LABEL,
    NULL_VALUE_TOKEN,
    SUMMARY_MODE_THRESHOLD,
} from './FilterStringAutoComplete.utils';
import { ManageFilterValuesModal } from './ManageFilterValuesModal';
import MultiValuePastePopover from './MultiValuePastePopover';
import { formatDisplayValue } from './utils';

type Props = Omit<PillsInputProps, 'onChange' | 'ref'> & {
    filterId: string;
    field: FilterableItem;
    values: string[];
    suggestions: string[];
    onChange: (values: string[]) => void;
    singleValue?: boolean;
    /** Show a static "(null)" option that toggles the rule's includeNull flag. */
    showNullOption?: boolean;
    includeNull?: boolean;
    onIncludeNullChange?: (includeNull: boolean) => void;
    comboboxProps?: ComboboxProps;
    onDropdownOpen?: () => void;
    onDropdownClose?: () => void;
    placeholder?: string;
    /** Opens the list on focus (default true). */
    openOnFocus?: boolean;
};

const RefreshIndicator: FC<{
    refreshedAtRef: React.RefObject<Date>;
    onRefresh: () => void;
}> = ({ refreshedAtRef, onRefresh }) => {
    const getUiString = useUiStrings();
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [displayTime, setDisplayTime] = useState(
        refreshedAtRef.current.toLocaleString(),
    );

    return (
        <Tooltip
            position="left"
            label={getUiString('filters.autocomplete.refreshTooltip')}
        >
            <Text
                size="xs"
                px="sm"
                py="xxs"
                className={classes.dropdownRefresh}
                onClick={() => {
                    onRefresh();
                    setIsRefreshing(true);
                }}
            >
                {interpolateUiString(
                    getUiString('filters.autocomplete.resultsLoadedAt'),
                    { time: displayTime },
                )}{' '}
                <MantineIcon
                    icon={IconRefresh}
                    display="inline"
                    size={12}
                    className={`${classes.refreshIcon} ${
                        isRefreshing ? classes.refreshIconSpin : ''
                    }`}
                    onAnimationEnd={() => {
                        setIsRefreshing(false);
                        setDisplayTime(refreshedAtRef.current.toLocaleString());
                    }}
                />
            </Text>
        </Tooltip>
    );
};

const ERROR_HEADLINE_KEY: Record<FieldValueSearchErrorKind, UiStringKey> = {
    configuration: 'filters.autocomplete.error.configuration',
    forbidden: 'filters.autocomplete.error.forbidden',
    warehouse: 'filters.autocomplete.error.warehouse',
    unknown: 'filters.autocomplete.error.unknown',
};

const RETRYABLE_ERROR_KINDS: FieldValueSearchErrorKind[] = [
    'warehouse',
    'unknown',
];

const SearchErrorIndicator: FC<{
    error: unknown;
    isRetrying: boolean;
    onRetry: () => void;
}> = ({ error, isRetrying, onRetry }) => {
    const getUiString = useUiStrings();
    const { kind, detail } = useMemo(
        () => classifyFieldValueSearchError(error),
        [error],
    );
    const canRetry = RETRYABLE_ERROR_KINDS.includes(kind);

    if (isRetrying) return <Loader size={14} color="gray" />;

    return (
        <HoverCard
            width={300}
            position="bottom-end"
            withArrow
            shadow="md"
            openDelay={150}
        >
            <HoverCard.Target>
                <ActionIcon
                    size="sm"
                    aria-label={
                        canRetry
                            ? getUiString(
                                  'filters.autocomplete.error.retryAriaLabel',
                              )
                            : getUiString(ERROR_HEADLINE_KEY[kind])
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={canRetry ? onRetry : undefined}
                    className={canRetry ? undefined : classes.defaultCursor}
                >
                    <MantineIcon icon={IconAlertCircle} color="red" />
                </ActionIcon>
            </HoverCard.Target>
            <HoverCard.Dropdown p="sm">
                <Stack gap="xs">
                    <Text fz="sm" fw={500}>
                        {getUiString(ERROR_HEADLINE_KEY[kind])}
                    </Text>
                    {detail ? (
                        <Text fz="xs" c="dimmed" lineClamp={4}>
                            {detail}
                        </Text>
                    ) : null}
                    <Text fz="xs">
                        {getUiString(
                            'filters.autocomplete.error.filterStillApplies',
                        )}
                    </Text>
                    {canRetry ? (
                        <Group justify="flex-end">
                            <Button
                                size="compact-xs"
                                variant="default"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={onRetry}
                            >
                                {getUiString(
                                    'filters.autocomplete.error.tryAgain',
                                )}
                            </Button>
                        </Group>
                    ) : null}
                </Stack>
            </HoverCard.Dropdown>
        </HoverCard>
    );
};

const FilterStringAutoComplete: FC<Props> = ({
    filterId,
    values,
    field,
    suggestions: initialSuggestionData,
    disabled,
    onChange,
    placeholder,
    onDropdownOpen,
    onDropdownClose,
    onFocus: onInputFocus,
    onBlur: onInputBlur,
    singleValue,
    showNullOption,
    includeNull,
    onIncludeNullChange,
    comboboxProps,
    ...rest
}) => {
    const getUiString = useUiStrings();
    // The "(null)" option is only meaningful for multi-value filters.
    const showNull = !!showNullOption && !singleValue;
    const multiSelectRef = useRef<HTMLInputElement>(null);
    const skipBlurCommitRef = useRef(false);
    const {
        projectUuid,
        getAutocompleteFilterGroup,
        getFieldValuesChartUuid,
        parameterValues,
    } = useFiltersContext();
    if (!projectUuid) {
        throw new Error('projectUuid is required in FiltersProvider');
    }

    const [search, setSearch] = useState('');
    // A search kept after a pick is a query, not a value: blur and Enter must not add it
    const [searchUsedForPick, setSearchUsedForPick] = useState(false);
    const [pastePopUpOpened, setPastePopUpOpened] = useState(false);
    const [tempPasteValues, setTempPasteValues] = useState<
        string | undefined
    >();
    const { ref: wrapperRef, hovered: isWrapperHovered } = useHover();

    const [
        manageValuesOpened,
        { open: openManageValuesInternal, close: closeManageValuesInternal },
    ] = useDisclosure(false);

    // Wrapper functions that also notify parent popover to prevent closing
    const openManageValues = useCallback(() => {
        openManageValuesInternal();
        onDropdownOpen?.();
    }, [openManageValuesInternal, onDropdownOpen]);

    const closeManageValues = useCallback(() => {
        closeManageValuesInternal();
        onDropdownClose?.();
    }, [closeManageValuesInternal, onDropdownClose]);

    const [forceRefresh, setForceRefresh] = useState<boolean>(false);

    const autocompleteFilterGroup = useMemo(
        () => getAutocompleteFilterGroup(filterId, field),
        [field, filterId, getAutocompleteFilterGroup],
    );

    const {
        isInitialLoading,
        results,
        refreshedAt,
        hasCachedResults,
        refetch,
        reset,
        error,
        isError,
        isFetching,
    } = useFieldValues(
        search,
        initialSuggestionData,
        projectUuid,
        field,
        filterId,
        autocompleteFilterGroup,
        true,
        forceRefresh,
        {
            refetchOnMount: 'always',
        },
        parameterValues,
        getFieldValuesChartUuid?.(field),
    );

    const refreshedAtRef = useRef(refreshedAt);
    refreshedAtRef.current = refreshedAt;

    useEffect(() => {
        if (forceRefresh) {
            refetch().then().catch(console.error); // This will skip queryKey cache from react query and refetch from backend
            setForceRefresh(false);
        }
    }, [forceRefresh, refetch]);
    const filterAutocomplete = isDimension(field)
        ? field.filterAutocomplete
        : undefined;

    const handleResetSearch = useCallback(() => {
        setTimeout(() => setSearch(() => ''), 0);
    }, [setSearch]);

    const handleChange = useCallback(
        (updatedValues: string[]) => {
            if (singleValue && updatedValues.length > 1) {
                onChange([updatedValues[updatedValues.length - 1]]);
            } else {
                onChange(uniq(updatedValues));
            }
            if (singleValue) {
                const input = multiSelectRef.current;
                if (input && document.activeElement === input) {
                    skipBlurCommitRef.current = true;
                    input.blur();
                }
            }
        },
        [onChange, singleValue],
    );

    const handleAdd = useCallback(
        (newValue: string) => {
            if (singleValue) {
                handleChange([newValue]);
            } else {
                handleChange([...values, newValue]);
            }
            return newValue;
        },
        [handleChange, values, singleValue],
    );

    const handleAddMultiple = useCallback(
        (newValues: string[]) => {
            if (singleValue && newValues.length > 0) {
                handleChange([newValues[newValues.length - 1]]);
            } else {
                handleChange([...values, ...newValues]);
            }
            return newValues;
        },
        [handleChange, values, singleValue],
    );

    const handlePaste = useCallback(
        (event: React.ClipboardEvent<HTMLInputElement>) => {
            const clipboardData = event.clipboardData.getData('Text');
            if (clipboardData.includes(',') || clipboardData.includes('\n')) {
                setTempPasteValues(clipboardData);
                setPastePopUpOpened(true);
            }
        },
        [],
    );

    // CSV import lives inside the Manage Values modal.

    useEffect(() => {
        if (singleValue && values.length > 1) {
            handleChange([values[values.length - 1]]);
        }
    }, [values, singleValue, handleChange]);

    const data = useMemo(() => {
        // Mantine does not show value tag if value is not found in data
        // so we need to add it manually here
        // also we are merging status indicator as a first item
        const resultLabels = new Map(
            results.map(({ value, label }) => [value, label]),
        );

        const valueData = uniq([
            ...results.map(({ value }) => value),
            ...values,
        ]).map((value) => ({
            value,
            label: resultLabels.get(value) ?? formatDisplayValue(value),
        }));
        const showNullInData =
            showNull && (!isInitialLoading || includeNull === true);

        return showNullInData
            ? [
                  ...valueData,
                  { value: NULL_VALUE_TOKEN, label: NULL_VALUE_LABEL },
              ]
            : valueData;
    }, [includeNull, isInitialLoading, results, showNull, values]);

    const isSummaryMode =
        !singleValue && values.length > SUMMARY_MODE_THRESHOLD;
    const hiddenCount = computeHiddenCount(values);

    const displayValues = useMemo(
        () => computeDisplayValues(values, singleValue),
        [singleValue, values],
    );

    const handleBlur = useCallback(
        (event: React.FocusEvent<HTMLInputElement>) => {
            if (skipBlurCommitRef.current) {
                skipBlurCommitRef.current = false;
            } else if (
                search !== '' &&
                !pastePopUpOpened &&
                !searchUsedForPick
            ) {
                handleAdd(search);
                handleResetSearch();
            }
            onInputBlur?.(event);
        },
        [
            handleAdd,
            handleResetSearch,
            onInputBlur,
            pastePopUpOpened,
            search,
            searchUsedForPick,
        ],
    );

    // Nothing to autocomplete (no warehouse fetch, no curated values):
    // the input is plain entry with no dropdown.
    const manualEntryOnly = isFilterAutocompleteManualOnly(filterAutocomplete);
    const searchedMaxResults = results.length >= MAX_AUTOCOMPLETE_RESULTS;
    const canRefreshAutocomplete =
        filterAutocomplete?.fetchFromWarehouse !== false &&
        !((filterAutocomplete?.values?.length ?? 0) > 0 && search.length === 0);
    return (
        <>
            <ManageFilterValuesModal
                opened={manageValuesOpened}
                onClose={closeManageValues}
                values={values}
                onChange={handleChange}
                title={getUiString('filters.manageValues.filterValuesTitle')}
            />

            <MultiValuePastePopover
                opened={pastePopUpOpened}
                onClose={() => {
                    setPastePopUpOpened(false);
                    setTempPasteValues(undefined);
                    // Clear now so the blur that follows doesn't commit the pasted text
                    setSearch('');
                }}
                onMultiValue={() => {
                    if (!tempPasteValues) {
                        setPastePopUpOpened(false);
                        return;
                    }
                    const clipboardDataArray = tempPasteValues
                        .split(/\,|\n/)
                        .map((s) => s.trim())
                        .filter((s) => s.length > 0);
                    handleAddMultiple(clipboardDataArray);
                }}
                onSingleValue={() => {
                    if (!tempPasteValues) {
                        setPastePopUpOpened(false);
                        return;
                    }
                    handleAdd(tempPasteValues);
                }}
            >
                {isSummaryMode ? (
                    <TextInput
                        size="xs"
                        w="100%"
                        readOnly
                        value={`${values.length.toLocaleString()} values selected`}
                        disabled={disabled}
                        rightSectionPointerEvents="all"
                        rightSection={
                            disabled ? null : (
                                <Tooltip label="Edit filter values">
                                    <ActionIcon
                                        aria-label="Edit filter values"
                                        onMouseDown={(event) =>
                                            event.preventDefault()
                                        }
                                        size="sm"
                                        onClick={() => openManageValues()}
                                    >
                                        <MantineIcon icon={IconListDetails} />
                                    </ActionIcon>
                                </Tooltip>
                            )
                        }
                        onClick={() => {
                            if (!disabled) openManageValues();
                        }}
                    />
                ) : (
                    <Box ref={wrapperRef} w="100%">
                        <MultiSelectCombobox
                            scrollAreaProps={{ type: 'always' }}
                            ref={multiSelectRef}
                            {...rest}
                            size="xs"
                            w="100%"
                            placeholder={
                                values.length > 0 || disabled
                                    ? undefined
                                    : manualEntryOnly
                                      ? 'Type a value and press Enter'
                                      : placeholder
                            }
                            disabled={disabled}
                            shouldCreate={(query: string) =>
                                !searchUsedForPick &&
                                query.trim().length > 0 &&
                                !values.includes(query)
                            }
                            createLabel={
                                <Group gap="xxs">
                                    <MantineIcon
                                        icon={IconPlus}
                                        color="blue.7"
                                        size="sm"
                                    />
                                    <Text c="blue.7" fz="sm" fw={500}>
                                        {interpolateUiString(
                                            getUiString(
                                                'filters.autocomplete.addValue',
                                            ),
                                            { value: search.trim() },
                                        )}
                                    </Text>
                                </Group>
                            }
                            classNames={{
                                input: classes.multiSelectInput,
                                section: classes.rightSectionGroup,
                            }}
                            searchValue={search}
                            onSearchChange={(next) => {
                                setSearchUsedForPick(false);
                                setSearch(next);
                            }}
                            clearSearchOnOptionSubmit={false}
                            comboboxProps={comboboxProps}
                            onPaste={handlePaste}
                            withDropdown={!manualEntryOnly}
                            nothingFoundMessage={
                                isInitialLoading
                                    ? getUiString(
                                          'filters.autocomplete.loading',
                                      )
                                    : getUiString(
                                          'filters.autocomplete.noResults',
                                      )
                            }
                            rightSectionWidth={30}
                            rightSectionPointerEvents="all"
                            rightSection={
                                <Group
                                    gap="xxs"
                                    wrap="nowrap"
                                    className={
                                        disabled ? classes.hidden : undefined
                                    }
                                >
                                    {!isInitialLoading && isError ? (
                                        <SearchErrorIndicator
                                            error={error}
                                            isRetrying={isFetching}
                                            onRetry={() => void refetch()}
                                        />
                                    ) : null}
                                    {/* Spinner takes the manage-values slot so it never overlaps pills */}
                                    {isInitialLoading ? (
                                        <Center w={24} h={24}>
                                            <Loader size={14} color="gray" />
                                        </Center>
                                    ) : (
                                        <Tooltip
                                            label={getUiString(
                                                'filters.autocomplete.editValuesTooltip',
                                            )}
                                        >
                                            <ActionIcon
                                                size="sm"
                                                onClick={openManageValues}
                                                className={
                                                    isWrapperHovered
                                                        ? undefined
                                                        : classes.hidden
                                                }
                                            >
                                                <MantineIcon
                                                    icon={IconListDetails}
                                                />
                                            </ActionIcon>
                                        </Tooltip>
                                    )}
                                </Group>
                            }
                            topContent={
                                searchedMaxResults ? (
                                    <Text
                                        c="dimmed"
                                        size="xs"
                                        px="sm"
                                        pt="xs"
                                        pb="xxs"
                                    >
                                        {interpolateUiString(
                                            getUiString(
                                                search
                                                    ? 'filters.autocomplete.maxResultsContinue'
                                                    : 'filters.autocomplete.maxResultsStart',
                                            ),
                                            { n: MAX_AUTOCOMPLETE_RESULTS },
                                        )}
                                    </Text>
                                ) : null
                            }
                            footer={
                                hasCachedResults && canRefreshAutocomplete ? (
                                    <RefreshIndicator
                                        refreshedAtRef={refreshedAtRef}
                                        onRefresh={() => {
                                            reset();
                                            setForceRefresh(true);
                                        }}
                                    />
                                ) : null
                            }
                            options={data}
                            limit={MAX_AUTOCOMPLETE_RESULTS}
                            selectedValues={
                                showNull && includeNull
                                    ? [...values, NULL_VALUE_TOKEN]
                                    : values
                            }
                            value={
                                showNull && includeNull
                                    ? [...displayValues, NULL_VALUE_TOKEN]
                                    : displayValues
                            }
                            renderPill={(itemValue, label, remove) => {
                                if (itemValue === MORE_VALUES_TOKEN) {
                                    return (
                                        <Pill
                                            className={classes.moreValuesPill}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={`Manage ${hiddenCount.toLocaleString()} more filter values`}
                                            onMouseDown={(event) => {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                if (!disabled)
                                                    openManageValues();
                                            }}
                                            onKeyDown={(event) => {
                                                if (
                                                    !disabled &&
                                                    (event.key === 'Enter' ||
                                                        event.key === ' ')
                                                ) {
                                                    event.preventDefault();
                                                    openManageValues();
                                                }
                                            }}
                                        >
                                            +{hiddenCount.toLocaleString()} more
                                        </Pill>
                                    );
                                }
                                if (singleValue) {
                                    return (
                                        <Text size="xs" lineClamp={1}>
                                            {label}
                                        </Text>
                                    );
                                }
                                return (
                                    <Pill
                                        withRemoveButton={!disabled}
                                        disabled={disabled}
                                        onRemove={remove}
                                        removeButtonProps={{
                                            'aria-label': `Remove ${label}`,
                                            'aria-hidden': false,
                                            onMouseDown: (event) =>
                                                event.preventDefault(),
                                        }}
                                    >
                                        {label}
                                    </Pill>
                                );
                            }}
                            renderOption={(option) =>
                                option.disabled ? (
                                    <Text c="dimmed">{option.label}</Text>
                                ) : (
                                    <Highlight highlight={search} fz="sm">
                                        {option.label}
                                    </Highlight>
                                )
                            }
                            onDropdownOpen={onDropdownOpen}
                            onDropdownClose={() => {
                                handleResetSearch();
                                onDropdownClose?.();
                            }}
                            onValueRemove={(itemValue) => {
                                if (itemValue === MORE_VALUES_TOKEN) {
                                    openManageValues();
                                    return;
                                }
                                if (itemValue === NULL_VALUE_TOKEN) {
                                    onIncludeNullChange?.(false);
                                    return;
                                }
                                const finalValues = mergeWithHiddenValues(
                                    displayValues.filter(
                                        (value) => value !== itemValue,
                                    ),
                                    displayValues,
                                    values,
                                );
                                handleChange(finalValues);
                            }}
                            onOptionSubmit={(itemValue) => {
                                setSearchUsedForPick(true);
                                if (itemValue === NULL_VALUE_TOKEN) {
                                    onIncludeNullChange?.(!includeNull);
                                } else if (isValueSelected(itemValue, values)) {
                                    handleChange(
                                        values.filter(
                                            (value) => value !== itemValue,
                                        ),
                                    );
                                } else {
                                    handleAdd(itemValue);
                                }
                            }}
                            onCreate={handleAdd}
                            onFocus={onInputFocus}
                            onBlur={handleBlur}
                        />
                    </Box>
                )}
            </MultiValuePastePopover>
        </>
    );
};

export default FilterStringAutoComplete;
