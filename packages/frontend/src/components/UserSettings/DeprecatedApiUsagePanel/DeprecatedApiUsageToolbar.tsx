import {
    DEPRECATED_API_USAGE_NO_PROJECT,
    isRequestMethod,
    type AuthType,
    type DeprecatedApiUsageFilterOption,
    type DeprecatedApiUsageFilterOptions,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsagePeriod,
    type DeprecatedApiUsageRemovalStatus,
} from '@lightdash/common';
import {
    ActionIcon,
    Divider,
    Group,
    SegmentedControl,
    Tooltip,
} from '@mantine/core';
import { IconFilterOff } from '@tabler/icons-react';
import { useMemo, type FC } from 'react';
import { ContentTableSearchInput } from '../../common/ContentTable';
import FilterFacet, { type FilterFacetOption } from '../../common/FilterFacet';
import MantineIcon from '../../common/MantineIcon';
import classes from './DeprecatedApiUsagePanel.module.css';
import {
    AUTH_TYPE_LABELS,
    EMPTY_FILTERS,
    getRequestMethodLabel,
    hasActiveFilters,
    REMOVAL_STATUS_LABELS,
} from './utils';

const PERIOD_OPTIONS = [
    { value: '7', label: '7 days' },
    { value: '30', label: '30 days' },
];

const REMOVAL_STATUSES: DeprecatedApiUsageRemovalStatus[] = [
    'overdue',
    'soon',
    'later',
];
const AUTH_TYPES: AuthType[] = [
    'pat',
    'service-account',
    'oauth',
    'jwt',
    'session',
];

const isRemovalStatus = (
    value: string,
): value is DeprecatedApiUsageRemovalStatus =>
    REMOVAL_STATUSES.some((status) => status === value);

const isAuthType = (value: string): value is AuthType =>
    AUTH_TYPES.some((authType) => authType === value);

const getCount = <T,>(
    options: DeprecatedApiUsageFilterOption<T>[] | undefined,
    value: T,
): number =>
    options?.find((option) => option.value === value)?.credentialCount ?? 0;

type Props = {
    /** What the period's usage can be filtered by; undefined while it loads. */
    filterOptions: DeprecatedApiUsageFilterOptions | undefined;
    filters: DeprecatedApiUsageFilters;
    onFiltersChange: (filters: DeprecatedApiUsageFilters) => void;
    period: DeprecatedApiUsagePeriod;
    onPeriodChange: (period: DeprecatedApiUsagePeriod) => void;
};

const DeprecatedApiUsageToolbar: FC<Props> = ({
    filterOptions,
    filters,
    onFiltersChange,
    period,
    onPeriodChange,
}) => {
    const isLoadingOptions = filterOptions === undefined;
    const options = useMemo(() => {
        const statuses: FilterFacetOption[] = REMOVAL_STATUSES.map(
            (status) => ({
                value: status,
                label: REMOVAL_STATUS_LABELS[status],
                count: getCount(filterOptions?.removalStatuses, status),
            }),
        );
        const authTypes: FilterFacetOption[] = AUTH_TYPES.map((authType) => ({
            value: authType,
            label: AUTH_TYPE_LABELS[authType],
            count: getCount(filterOptions?.authTypes, authType),
        }));
        const projects: FilterFacetOption[] = (
            filterOptions?.projects ?? []
        ).map((project) => {
            const noProjectLabel =
                project.projectUuid === null ? 'No project' : 'Unknown project';
            return {
                value: project.projectUuid ?? DEPRECATED_API_USAGE_NO_PROJECT,
                label: project.projectName ?? noProjectLabel,
                count: project.credentialCount,
            };
        });
        const requestMethods: FilterFacetOption[] = (
            filterOptions?.requestMethods ?? []
        ).map((option) => ({
            value: option.value,
            label: getRequestMethodLabel(option.value),
            count: option.credentialCount,
        }));
        return { statuses, authTypes, projects, requestMethods };
    }, [filterOptions]);

    return (
        <Group
            justify="space-between"
            gap="md"
            wrap="nowrap"
            px="md"
            py="sm"
            className={classes.toolbar}
        >
            <Group gap="xs" flex={1}>
                <ContentTableSearchInput
                    collapsedWidth={220}
                    expandedWidth={280}
                    placeholder="Search credentials..."
                    tooltipLabel="Search by credential, owner, project, client or endpoint"
                    value={filters.search}
                    onChange={(search) =>
                        onFiltersChange({ ...filters, search })
                    }
                />
                <Divider orientation="vertical" h={20} />
                <FilterFacet
                    label="Removal"
                    options={options.statuses}
                    selected={filters.removalStatuses}
                    loading={isLoadingOptions}
                    onChange={(selected) =>
                        onFiltersChange({
                            ...filters,
                            removalStatuses: selected.filter(isRemovalStatus),
                        })
                    }
                />
                <FilterFacet
                    label="Type"
                    options={options.authTypes}
                    selected={filters.authTypes}
                    loading={isLoadingOptions}
                    onChange={(selected) =>
                        onFiltersChange({
                            ...filters,
                            authTypes: selected.filter(isAuthType),
                        })
                    }
                />
                <FilterFacet
                    label="Project"
                    options={options.projects}
                    selected={filters.projects}
                    loading={isLoadingOptions}
                    onChange={(projects) =>
                        onFiltersChange({ ...filters, projects })
                    }
                />
                <FilterFacet
                    label="Client"
                    options={options.requestMethods}
                    selected={filters.requestMethods}
                    loading={isLoadingOptions}
                    onChange={(selected) =>
                        onFiltersChange({
                            ...filters,
                            requestMethods: selected.filter(isRequestMethod),
                        })
                    }
                />
                {hasActiveFilters(filters) && (
                    <Tooltip label="Clear filters">
                        <ActionIcon
                            aria-label="Clear filters"
                            onClick={() => onFiltersChange(EMPTY_FILTERS)}
                        >
                            <MantineIcon icon={IconFilterOff} />
                        </ActionIcon>
                    </Tooltip>
                )}
            </Group>
            <SegmentedControl
                size="xs"
                flex="0 0 auto"
                aria-label="Calls in the last"
                data={PERIOD_OPTIONS}
                value={String(period)}
                onChange={(value) => onPeriodChange(value === '7' ? 7 : 30)}
            />
        </Group>
    );
};

export default DeprecatedApiUsageToolbar;
