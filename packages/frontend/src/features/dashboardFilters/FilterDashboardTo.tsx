import {
    FilterOperator,
    friendlyName,
    interpolateUiString,
    type FilterDashboardToRule,
} from '@lightdash/common';
import { Group, Menu, Text } from '@mantine/core';
import { IconFilter, IconFilterX } from '@tabler/icons-react';
import { isNil } from 'es-toolkit/compat';
import { Fragment, useContext, type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import TruncatedText from '../../components/common/TruncatedText';
import { useUiStrings } from '../../ee/providers/Embed/useUiStrings';
import useDashboardContext from '../../providers/Dashboard/useDashboardContext';
import { ReadOnlyDashboardContext } from '../dashboard/ReadOnlyDashboardContext';

const MAX_FILTER_VALUE_WIDTH = 250;

type Props = {
    filters: FilterDashboardToRule[];
    onAddFilter?: (filter: FilterDashboardToRule, isTemporary: boolean) => void;
    /** Whether to render the leading divider. False when this is the first section in the menu. */
    withDivider?: boolean;
};

const getExcludeFilter = (
    filter: FilterDashboardToRule,
): FilterDashboardToRule => ({
    ...filter,
    operator:
        filter.operator === FilterOperator.NULL
            ? FilterOperator.NOT_NULL
            : FilterOperator.NOT_EQUALS,
});

export const FilterDashboardTo: FC<Props> = ({
    filters,
    onAddFilter,
    withDivider = true,
}) => {
    const getUiString = useUiStrings();
    const addDimensionDashboardFilter = useDashboardContext(
        (c) => c.addDimensionDashboardFilter,
    );
    const addFilterCallback = onAddFilter ?? addDimensionDashboardFilter;
    const isReadOnly = useContext(ReadOnlyDashboardContext);
    if (isReadOnly) return null;
    return (
        <>
            {withDivider && <Menu.Divider />}

            {filters.map((filter) => {
                const fieldName = friendlyName(filter.target.fieldName);
                const valueText =
                    filter.operator === FilterOperator.NULL
                        ? 'null'
                        : filter.values && !isNil(filter.values[0])
                          ? String(filter.values[0])
                          : '';

                return (
                    <Fragment key={filter.id}>
                        <Menu.Label>
                            {interpolateUiString(
                                getUiString('filters.crossFilter.menuLabel'),
                                { field: fieldName },
                            )}
                        </Menu.Label>
                        {(
                            [
                                {
                                    label: getUiString(
                                        'filters.crossFilter.showOnly',
                                    ),
                                    icon: IconFilter,
                                    getFilter: () => filter,
                                },
                                {
                                    label: getUiString(
                                        'filters.crossFilter.exclude',
                                    ),
                                    icon: IconFilterX,
                                    getFilter: () => getExcludeFilter(filter),
                                },
                            ] as const
                        ).map(({ label, icon, getFilter }) => (
                            <Menu.Item
                                key={label}
                                leftSection={<MantineIcon icon={icon} />}
                                onClick={() =>
                                    addFilterCallback(getFilter(), true)
                                }
                            >
                                <Group gap={4} wrap="nowrap">
                                    <Text span>{label}</Text>
                                    <TruncatedText
                                        inline
                                        fw={500}
                                        fz="inherit"
                                        maxWidth={MAX_FILTER_VALUE_WIDTH}
                                    >
                                        {valueText}
                                    </TruncatedText>
                                </Group>
                            </Menu.Item>
                        ))}
                    </Fragment>
                );
            })}
        </>
    );
};
