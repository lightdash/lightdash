import {
    CheckIcon,
    Combobox,
    Group,
    Pill,
    PillsInput,
    ScrollArea,
    Text,
    useCombobox,
    type ComboboxProps,
    type PillsInputProps,
    type ScrollAreaProps,
} from '@mantine/core';
import {
    Fragment,
    forwardRef,
    useMemo,
    type KeyboardEvent,
    type ReactNode,
} from 'react';

export type MultiSelectComboboxOption = {
    value: string;
    label: string;
    disabled?: boolean;
    group?: string;
};

type Props = Omit<PillsInputProps, 'onChange' | 'ref'> & {
    options: MultiSelectComboboxOption[];
    value: string[];
    selectedValues?: string[];
    searchValue: string;
    onSearchChange: (value: string) => void;
    onValueRemove: (value: string) => void;
    onOptionSubmit: (value: string) => void;
    onClear?: () => void;
    placeholder?: string;
    'data-autofocus'?: boolean;
    readOnly?: boolean;
    name?: string;
    form?: string;
    hiddenInputValuesDivider?: string;
    nothingFoundMessage?: ReactNode;
    createLabel?: ReactNode;
    onCreate?: (value: string) => void;
    /** When false, the caller owns the search text after a create, e.g. to keep it while showing a validation error. */
    clearSearchOnCreate?: boolean;
    shouldCreate?: (value: string) => boolean;
    filterOptions?: boolean;
    /** When false, no dropdown is shown — the input is plain entry (type + Enter). */
    withDropdown?: boolean;
    limit?: number;
    hidePickedOptions?: boolean;
    maxValues?: number;
    maxDropdownHeight?: number;
    topContent?: ReactNode;
    footer?: ReactNode;
    comboboxProps?: ComboboxProps;
    scrollAreaProps?: ScrollAreaProps;
    /** When false, the search text survives a pick so several matches can be picked in a row. */
    clearSearchOnOptionSubmit?: boolean;
    /** Opens the list on focus (default true); else typing, a click or ArrowDown opens it. */
    openOnFocus?: boolean;
    renderOption?: (
        option: MultiSelectComboboxOption,
        selected: boolean,
    ) => ReactNode;
    renderPill?: (
        value: string,
        label: string,
        onRemove: () => void,
    ) => ReactNode;
    onDropdownOpen?: () => void;
    onDropdownClose?: () => void;
    onFocus?: React.FocusEventHandler<HTMLInputElement>;
    onBlur?: React.FocusEventHandler<HTMLInputElement>;
    onPaste?: React.ClipboardEventHandler<HTMLInputElement>;
    onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
};

const CREATE_VALUE = '__lightdash_create_value__';

export const MultiSelectCombobox = forwardRef<HTMLInputElement, Props>(
    (
        {
            options,
            value,
            selectedValues = value,
            searchValue,
            onSearchChange,
            onValueRemove,
            onOptionSubmit,
            onClear,
            placeholder,
            disabled,
            readOnly,
            name,
            form,
            hiddenInputValuesDivider,
            nothingFoundMessage,
            createLabel,
            onCreate,
            clearSearchOnCreate = true,
            shouldCreate = (query) => query.trim().length > 0,
            filterOptions = true,
            withDropdown = true,
            limit = Infinity,
            hidePickedOptions = false,
            maxValues,
            maxDropdownHeight = 220,
            topContent,
            footer,
            comboboxProps,
            scrollAreaProps,
            clearSearchOnOptionSubmit = true,
            openOnFocus = true,
            renderOption,
            renderPill,
            onDropdownOpen,
            onDropdownClose,
            onFocus,
            onBlur,
            onPaste,
            onKeyDown,
            autoFocus,
            'data-autofocus': dataAutofocus,
            ...pillsInputProps
        },
        ref,
    ) => {
        const combobox = useCombobox({
            onDropdownOpen: () => {
                combobox.updateSelectedOptionIndex('active');
                onDropdownOpen?.();
            },
            onDropdownClose: () => {
                combobox.resetSelectedOption();
                onDropdownClose?.();
            },
        });
        const labels = useMemo(
            () =>
                new Map(options.map((option) => [option.value, option.label])),
            [options],
        );
        const selectedValuesSet = useMemo(
            () => new Set(selectedValues),
            [selectedValues],
        );
        const normalizedSearch = searchValue.trim().toLowerCase();
        const atMaxValues =
            maxValues !== undefined && selectedValues.length >= maxValues;
        const visibleOptions = useMemo(
            () =>
                options
                    .filter(
                        (option) =>
                            (!hidePickedOptions ||
                                !selectedValuesSet.has(option.value)) &&
                            (!filterOptions ||
                                option.label
                                    .trim()
                                    .toLowerCase()
                                    .includes(normalizedSearch)),
                    )
                    .slice(0, limit),
            [
                filterOptions,
                hidePickedOptions,
                limit,
                normalizedSearch,
                options,
                selectedValuesSet,
            ],
        );
        const groups = useMemo(() => {
            const grouped = new Map<string, MultiSelectComboboxOption[]>();
            const ungrouped: MultiSelectComboboxOption[] = [];
            const values = new Set<string>();
            visibleOptions.forEach((option) => {
                if (values.has(option.value)) {
                    if (import.meta.env.DEV) {
                        console.error(
                            `Duplicate MultiSelect option value: ${option.value}`,
                        );
                    }
                    return;
                }
                values.add(option.value);
                if (!option.group) {
                    ungrouped.push(option);
                    return;
                }
                const items = grouped.get(option.group) ?? [];
                items.push(option);
                grouped.set(option.group, items);
            });
            const result: Array<{
                group?: string;
                options: MultiSelectComboboxOption[];
            }> = Array.from(grouped, ([group, groupOptions]) => ({
                group,
                options: groupOptions,
            }));
            if (ungrouped.length > 0) {
                result.push({ options: ungrouped });
            }
            return result;
        }, [visibleOptions]);
        const trimmedSearch = searchValue.trim();
        const canCreate =
            !atMaxValues &&
            !!onCreate &&
            shouldCreate(trimmedSearch) &&
            !options.some((option) => option.value === trimmedSearch);
        const hasOptions = visibleOptions.length > 0 || canCreate;
        const hasDropdownContent =
            hasOptions || !!nothingFoundMessage || !!topContent || !!footer;
        const clearable =
            !!onClear && value.length > 0 && !disabled && !readOnly;

        const submitCreate = () => {
            if (!canCreate) return;
            onCreate(trimmedSearch);
            if (clearSearchOnCreate) onSearchChange('');
            combobox.resetSelectedOption();
        };

        const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
            if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                canCreate &&
                combobox.getSelectedOptionIndex() === -1
            ) {
                event.preventDefault();
                submitCreate();
            } else if (
                event.key === 'Backspace' &&
                !event.nativeEvent.isComposing &&
                !disabled &&
                !readOnly &&
                searchValue.length === 0 &&
                value.length > 0
            ) {
                onValueRemove(value[value.length - 1]);
            }
            onKeyDown?.(event);
        };

        return (
            <>
                <Combobox
                    store={combobox}
                    withinPortal
                    size={pillsInputProps.size}
                    {...comboboxProps}
                    readOnly={readOnly || atMaxValues}
                    onOptionSubmit={(nextValue) => {
                        if (nextValue === CREATE_VALUE) {
                            submitCreate();
                            return;
                        }
                        const isSelected = selectedValuesSet.has(nextValue);
                        if (!isSelected && atMaxValues) return;

                        onOptionSubmit(nextValue);
                        // A kept search keeps the list, so the highlight stays valid for Enter
                        if (clearSearchOnOptionSubmit) {
                            onSearchChange('');
                            combobox.resetSelectedOption();
                        }
                        if (
                            !isSelected &&
                            maxValues !== undefined &&
                            selectedValues.length + 1 >= maxValues
                        ) {
                            combobox.closeDropdown();
                        }
                    }}
                >
                    <Combobox.DropdownTarget>
                        <PillsInput
                            {...pillsInputProps}
                            disabled={disabled}
                            rightSection={
                                pillsInputProps.rightSection ||
                                (clearable ? (
                                    <Combobox.ClearButton onClear={onClear} />
                                ) : undefined)
                            }
                            rightSectionPointerEvents={
                                pillsInputProps.rightSectionPointerEvents ??
                                (clearable ? 'all' : undefined)
                            }
                            onClick={() => {
                                if (
                                    withDropdown &&
                                    !disabled &&
                                    !readOnly &&
                                    !atMaxValues
                                ) {
                                    combobox.openDropdown();
                                }
                            }}
                        >
                            <Pill.Group>
                                {value.map((itemValue) => {
                                    const label =
                                        labels.get(itemValue) ?? itemValue;
                                    const remove = () =>
                                        onValueRemove(itemValue);
                                    return renderPill ? (
                                        <Fragment key={itemValue}>
                                            {renderPill(
                                                itemValue,
                                                label,
                                                remove,
                                            )}
                                        </Fragment>
                                    ) : (
                                        <Pill
                                            key={itemValue}
                                            withRemoveButton={
                                                !disabled && !readOnly
                                            }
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
                                })}
                                <Combobox.EventsTarget>
                                    <PillsInput.Field
                                        ref={ref}
                                        autoFocus={autoFocus}
                                        data-autofocus={dataAutofocus}
                                        value={searchValue}
                                        placeholder={
                                            value.length > 0
                                                ? undefined
                                                : placeholder
                                        }
                                        disabled={disabled}
                                        readOnly={readOnly || atMaxValues}
                                        onChange={(event) => {
                                            onSearchChange(
                                                event.currentTarget.value,
                                            );
                                            if (withDropdown) {
                                                combobox.openDropdown();
                                                combobox.updateSelectedOptionIndex();
                                            }
                                        }}
                                        onFocus={(event) => {
                                            if (
                                                openOnFocus &&
                                                withDropdown &&
                                                !disabled &&
                                                !readOnly &&
                                                !atMaxValues
                                            ) {
                                                combobox.openDropdown();
                                            }
                                            onFocus?.(event);
                                        }}
                                        onBlur={(event) => {
                                            combobox.closeDropdown();
                                            onBlur?.(event);
                                        }}
                                        onPaste={onPaste}
                                        onKeyDown={handleKeyDown}
                                    />
                                </Combobox.EventsTarget>
                            </Pill.Group>
                        </PillsInput>
                    </Combobox.DropdownTarget>

                    <Combobox.Dropdown
                        hidden={
                            !withDropdown ||
                            disabled ||
                            readOnly ||
                            atMaxValues ||
                            !hasDropdownContent
                        }
                    >
                        <Combobox.Options>
                            <ScrollArea.Autosize
                                mah={maxDropdownHeight}
                                type="scroll"
                                scrollbarSize="var(--combobox-padding)"
                                offsetScrollbars="y"
                                {...scrollAreaProps}
                            >
                                {topContent}
                                {groups.map((group, groupIndex) => {
                                    const children = group.options.map(
                                        (option) => {
                                            const selected =
                                                selectedValuesSet.has(
                                                    option.value,
                                                );
                                            return (
                                                <Combobox.Option
                                                    key={option.value}
                                                    value={option.value}
                                                    disabled={option.disabled}
                                                    active={selected}
                                                >
                                                    <Group
                                                        gap="xs"
                                                        wrap="nowrap"
                                                    >
                                                        <CheckIcon
                                                            size={12}
                                                            opacity={
                                                                selected ? 1 : 0
                                                            }
                                                            aria-hidden
                                                        />
                                                        {renderOption?.(
                                                            option,
                                                            selected,
                                                        ) ?? option.label}
                                                    </Group>
                                                </Combobox.Option>
                                            );
                                        },
                                    );
                                    return group.group ? (
                                        <Combobox.Group
                                            key={`${group.group}-${groupIndex}`}
                                            label={group.group}
                                        >
                                            {children}
                                        </Combobox.Group>
                                    ) : (
                                        children
                                    );
                                })}
                                {canCreate && (
                                    <Combobox.Option
                                        value={CREATE_VALUE}
                                        data-create-option
                                        fw={500}
                                    >
                                        {createLabel ?? (
                                            <Text c="indigo">
                                                Add "${trimmedSearch}"
                                            </Text>
                                        )}
                                    </Combobox.Option>
                                )}
                                {!hasOptions && nothingFoundMessage && (
                                    <Combobox.Empty>
                                        {nothingFoundMessage}
                                    </Combobox.Empty>
                                )}
                            </ScrollArea.Autosize>
                        </Combobox.Options>
                        {footer && (
                            <Combobox.Footer
                                onMouseDown={(event) => event.preventDefault()}
                            >
                                {footer}
                            </Combobox.Footer>
                        )}
                    </Combobox.Dropdown>
                </Combobox>
                {name && (
                    <Combobox.HiddenInput
                        name={name}
                        form={form}
                        value={selectedValues}
                        valuesDivider={hiddenInputValuesDivider}
                        disabled={disabled}
                    />
                )}
            </>
        );
    },
);

MultiSelectCombobox.displayName = 'MultiSelectCombobox';
