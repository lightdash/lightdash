import {
    getItemId,
    type DashboardFilterableField,
    type Dimension,
    type CustomSqlDimension,
    type Field,
} from '@lightdash/common';
import { Combobox, Input, InputBase, Select, Text } from '@mantine/core';
import {
    useEffect,
    useRef,
    useState,
    type FC,
    type FocusEvent,
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
} from 'react';
import FieldSelect from '../../components/common/FieldSelect';
import { getFieldSelectLabel } from '../../components/common/FieldSelect/fieldSelectLabel';

// Past this many columns the dropdown is searchable
const SEARCH_THRESHOLD = 8;

// A field tile's fields go through the shipped field select, as the shipped
// tile select lists them; a SQL tile's columns through a plain select. A
// composer chart tile with both lists its columns (`toSqlColumnItem`) in a
// group after its fields, as the shipped tile select does
type SelectOptions =
    | { kind: 'fields'; fields: DashboardFilterableField[] }
    | {
          kind: 'fieldsAndColumns';
          fields: DashboardFilterableField[];
          columns: Dimension[];
          columnsGroupLabel: string;
          // The value is one of the columns, not a field id
          isColumnValue: boolean;
      }
    | { kind: 'columns'; columns: string[] }
    | {
          kind: 'options';
          options: { value: string; label: string; disabled: boolean }[];
      };

type Props = {
    'aria-label': string;
    leftSection: ReactNode;
    options: SelectOptions;
    nothingFoundMessage: string;
    // Null shows the placeholder; a value can be cleared back to null
    value: string | null;
    placeholder: string;
    // Accessible name of the clear button
    clearLabel: string;
    // `isSqlColumn`: the value is a column of `columns` or `fieldsAndColumns`
    onChange: (value: string | null, isSqlColumn: boolean) => void;
    onReselect?: (value: string) => void;
};

// A closed select costs a combobox, a popover and every option in the DOM,
// once per tile. This stands in for it and mounts the real one, already open,
// on the first click or opening key press.
export const LazySelect: FC<Props> = ({
    'aria-label': ariaLabel,
    leftSection,
    options,
    nothingFoundMessage,
    value,
    placeholder,
    clearLabel,
    onChange,
    onReselect,
}) => {
    const [isActivated, setIsActivated] = useState(false);
    const [isListOpen, setIsListOpen] = useState(true);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Mantine hides its clear button from the keyboard and screen readers;
    // here it is the only way to clear, so it is a named tab stop
    const clearButtonProps = {
        'aria-label': clearLabel,
        'aria-hidden': false,
        tabIndex: 0,
        // The button unmounts once cleared: keep keyboard focus on the select
        onClick: (event: MouseEvent<HTMLButtonElement>) => {
            if (event.currentTarget !== document.activeElement) return;
            (triggerRef.current ?? inputRef.current)?.focus();
        },
    };

    const hasFields =
        options.kind === 'fields' || options.kind === 'fieldsAndColumns';
    const searchable =
        hasFields ||
        (options.kind === 'columns'
            ? options.columns.length
            : options.options.length) > SEARCH_THRESHOLD;
    const isColumnValue =
        options.kind === 'fieldsAndColumns' && options.isColumnValue;
    const valueColumn = isColumnValue
        ? options.columns.find((column) => column.name === value)
        : undefined;
    const valueField =
        hasFields && value !== null && !isColumnValue
            ? options.fields.find((field) => getItemId(field) === value)
            : undefined;

    // The page scrolls as a whole, so a tile slides under the pinned bar
    // without being clipped. The list closes once its select is covered
    const isListShown = isActivated && isListOpen;
    useEffect(() => {
        if (!isListShown) return;
        const closeWhenCovered = () => {
            const input = inputRef.current;
            if (input === null || !document.elementFromPoint) return;
            const { left, top, width, height } = input.getBoundingClientRect();
            const onTop = document.elementFromPoint(
                left + width / 2,
                top + height / 2,
            );
            // Null is off screen; its own wrapper holds the icons around it
            if (onTop === null || !input.parentElement?.contains(onTop))
                setIsListOpen(false);
        };
        window.addEventListener('scroll', closeWhenCovered, {
            capture: true,
            passive: true,
        });
        return () =>
            window.removeEventListener('scroll', closeWhenCovered, true);
    }, [isListShown]);

    if (!isActivated) {
        const activate = () => setIsActivated(true);
        const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            activate();
        };
        // The label the shipped field select gives the value
        const label =
            options.kind === 'fields' || options.kind === 'fieldsAndColumns'
                ? (valueColumn?.name ??
                  (valueField && getFieldSelectLabel(valueField, false)))
                : options.kind === 'columns'
                  ? (options.columns.find((column) => column === value) ??
                    undefined)
                  : options.options.find((option) => option.value === value)
                        ?.label;
        return (
            <InputBase
                ref={triggerRef}
                component="button"
                type="button"
                size="xs"
                pointer
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={false}
                leftSection={leftSection}
                // The same sections the real select builds, so nothing moves
                // when it takes over. Clearing does not mount it.
                __defaultRightSection={<Combobox.Chevron size="xs" />}
                __clearSection={
                    <Combobox.ClearButton
                        {...clearButtonProps}
                        onClear={() => onChange(null, false)}
                    />
                }
                __clearable={value !== null}
                rightSectionPointerEvents="none"
                // Enter and Space reach a button as a click
                onClick={activate}
                onKeyDown={handleKeyDown}
            >
                <Text component="span" display="block" inherit truncate>
                    {label ?? (
                        <Input.Placeholder>{placeholder}</Input.Placeholder>
                    )}
                </Text>
            </InputBase>
        );
    }

    const sharedProps = {
        size: 'xs',
        'aria-label': ariaLabel,
        clearable: true,
        clearButtonProps,
        placeholder,
        autoFocus: true,
        dropdownOpened: isListOpen,
        onDropdownOpen: () => setIsListOpen(true),
        onDropdownClose: () => setIsListOpen(false),
        // Focus alone never opens the list: clearing puts focus back here
        openOnFocus: false,
        comboboxProps: { withinPortal: true },
        leftSection,
        searchable,
        // Typing replaces the current choice instead of appending to it
        onFocus: (event: FocusEvent<HTMLInputElement>) => {
            if (searchable) event.currentTarget.select();
        },
        nothingFoundMessage,
    } as const;

    if (options.kind === 'fields')
        return (
            <FieldSelect
                {...sharedProps}
                ref={inputRef}
                miw={0}
                item={valueField}
                items={options.fields}
                onChange={(field) =>
                    onChange(field ? getItemId(field) : null, false)
                }
            />
        );

    if (options.kind === 'fieldsAndColumns') {
        const fields: (Field | CustomSqlDimension)[] = options.fields;
        const item: Field | CustomSqlDimension | undefined =
            valueColumn ?? valueField;
        return (
            <FieldSelect
                {...sharedProps}
                ref={inputRef}
                miw={0}
                item={item}
                items={fields}
                addItems={options.columns}
                addItemsGroupLabel={options.columnsGroupLabel}
                onChange={(picked) => {
                    if (!picked) return onChange(null, false);
                    // By the list it came from: a real table may share the columns' table name
                    return options.columns.some((column) => column === picked)
                        ? onChange(picked.name, true)
                        : onChange(getItemId(picked), false);
                }}
            />
        );
    }

    return (
        <Select
            {...sharedProps}
            ref={inputRef}
            allowDeselect={false}
            data={
                options.kind === 'columns' ? options.columns : options.options
            }
            value={value}
            onChange={(next) => onChange(next, options.kind === 'columns')}
            onOptionSubmit={
                onReselect
                    ? (selected) => {
                          if (selected === value) onReselect(selected);
                      }
                    : undefined
            }
        />
    );
};
