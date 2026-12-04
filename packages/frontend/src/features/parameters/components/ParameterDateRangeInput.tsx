import {
    FilterOperator,
    FilterType,
    getFilterOptions,
    isDateRangeParameterValue,
    isValidDateRangeParameterValue,
    resolveParameterDefault,
    UnitOfTime,
    type DateFilterRule,
    type LightdashProjectParameter,
    type ParameterValue,
} from '@lightdash/common';
import { ActionIcon, Group, Select, Stack, Text } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { isEqual } from 'es-toolkit/compat';
import { useState, type FC } from 'react';
import DateFilterInputs from '../../../components/common/Filters/FilterInputs/DateFilterInputs';
import FilterUnitOfTimeAutoComplete from '../../../components/common/Filters/FilterInputs/FilterUnitOfTimeAutoComplete';
import FiltersProvider from '../../../components/common/Filters/FiltersProvider';
import MantineIcon from '../../../components/common/MantineIcon';
import { Z_INDEX_FLOATING } from '../../../components/common/Page/constants';
import { useUiStrings } from '../../../ee/providers/Embed/useUiStrings';
import { useProjectQueryTimezone } from '../hooks/useProjectQueryTimezone';
import { useProjectStartOfWeek } from '../hooks/useProjectStartOfWeek';
import {
    DATE_RANGE_FIELD,
    DATE_RANGE_OPERATORS,
    getDateRangeRuleForOperator,
    getDateRangeValueFromRule,
    getRuleFromDateRangeValue,
} from '../utils/parameterDateRange';
import { getResolvedDateRangeText } from '../utils/parameterDisplayValue';

type Props = {
    paramKey: string;
    parameter: LightdashProjectParameter;
    value: ParameterValue | null;
    onParameterChange: (paramKey: string, value: ParameterValue | null) => void;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    disabled?: boolean;
    isError?: boolean;
};

const POPOVER_PROPS = { withinPortal: false };

// A range is a date filter's operator and value inputs on a date field of no table
const ParameterDateRangeInput: FC<Props> = ({
    paramKey,
    parameter,
    value,
    onParameterChange,
    size = 'xs',
    disabled,
    isError,
}) => {
    const getUiString = useUiStrings();
    const timezone = useProjectQueryTimezone();
    const startOfWeek = useProjectStartOfWeek();
    // While an edit is incomplete (an empty count) there is no value to save;
    // it only stands while the value it started from does
    const [pending, setPending] = useState<{
        rule: DateFilterRule;
        from: ParameterValue | null;
    } | null>(null);
    // Once the value moves away the edit is gone, even if it comes back
    if (pending !== null && !isEqual(pending.from, value)) setPending(null);
    const draft =
        pending !== null && isEqual(pending.from, value) ? pending.rule : null;

    const resolvedDefault = resolveParameterDefault(
        parameter,
        new Date(),
        timezone,
    );
    // A malformed saved value counts as empty
    const rangeValue = isValidDateRangeParameterValue(value) ? value : null;
    const shown =
        rangeValue ??
        (isDateRangeParameterValue(resolvedDefault) ? resolvedDefault : null);
    const rule =
        draft ?? (shown ? getRuleFromDateRangeValue(paramKey, shown) : null);

    const handleRuleChange = (next: DateFilterRule) => {
        const nextValue = getDateRangeValueFromRule(next);
        setPending(nextValue === null ? { rule: next, from: value } : null);
        if (nextValue !== null) onParameterChange(paramKey, nextValue);
    };

    const resolved =
        draft === null && shown !== null
            ? getResolvedDateRangeText(shown, {
                  timezone,
                  startOfWeek,
                  getUiString,
              })
            : null;

    return (
        <FiltersProvider startOfWeek={startOfWeek} popoverProps={POPOVER_PROPS}>
            <Stack gap="xs" w="100%">
                <Group gap="xs" wrap="nowrap">
                    <Select
                        flex={1}
                        size={size}
                        allowDeselect={false}
                        data={getFilterOptions(
                            [...DATE_RANGE_OPERATORS],
                            getUiString,
                        )}
                        value={rule?.operator ?? null}
                        disabled={disabled}
                        error={isError}
                        placeholder={getUiString(
                            'filters.selectValuePlaceholder',
                        )}
                        onChange={(operator) =>
                            operator &&
                            handleRuleChange(
                                getDateRangeRuleForOperator(
                                    paramKey,
                                    operator as FilterOperator,
                                ),
                            )
                        }
                        comboboxProps={{
                            withinPortal: false,
                            zIndex: Z_INDEX_FLOATING,
                        }}
                    />
                    {rangeValue !== null && !disabled && (
                        <ActionIcon
                            size={size}
                            aria-label={getUiString('parameters.clear')}
                            onClick={() => {
                                setPending(null);
                                onParameterChange(paramKey, null);
                            }}
                        >
                            <MantineIcon icon={IconX} />
                        </ActionIcon>
                    )}
                </Group>
                {rule?.operator === FilterOperator.IN_THE_CURRENT ? (
                    <FilterUnitOfTimeAutoComplete
                        isTimestamp={false}
                        minUnitOfTime={UnitOfTime.weeks}
                        unitOfTime={rule.settings?.unitOfTime}
                        showOptionsInPlural={false}
                        showCompletedOptions={false}
                        completed={false}
                        disabled={disabled}
                        comboboxProps={{
                            withinPortal: false,
                            zIndex: Z_INDEX_FLOATING,
                        }}
                        onChange={({ unitOfTime }) =>
                            handleRuleChange({
                                ...rule,
                                settings: { unitOfTime, completed: false },
                            })
                        }
                    />
                ) : (
                    rule && (
                        <DateFilterInputs
                            filterType={FilterType.DATE}
                            field={DATE_RANGE_FIELD}
                            rule={rule}
                            disabled={disabled}
                            popoverProps={POPOVER_PROPS}
                            onChange={handleRuleChange}
                        />
                    )
                )}
                {resolved && (
                    <Text size="xs" c="dimmed">
                        {resolved}
                    </Text>
                )}
            </Stack>
        </FiltersProvider>
    );
};

export default ParameterDateRangeInput;
