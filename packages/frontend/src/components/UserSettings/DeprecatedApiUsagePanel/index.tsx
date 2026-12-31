import {
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsagePeriod,
    type DeprecatedApiUsageSort,
} from '@lightdash/common';
import { useDebouncedValue, useDisclosure } from '@mantine/hooks';
import { useMemo, useState, type FC } from 'react';
import useHealth from '../../../hooks/health/useHealth';
import {
    useDeprecatedApiUsageFilterOptions,
    useInfiniteDeprecatedApiUsageCredentials,
} from '../../../hooks/useDeprecatedApiUsage';
import InlineErrorState from '../../common/InlineErrorState';
import CredentialTable from './CredentialTable';
import DeprecatedApiUsageToolbar from './DeprecatedApiUsageToolbar';
import UsageDetailDrawer from './UsageDetailDrawer';
import {
    DEFAULT_SORT,
    EMPTY_FILTERS,
    hasActiveFilters,
    PAGE_SIZE,
} from './utils';

const DEFAULT_PERIOD: DeprecatedApiUsagePeriod = 30;
const SEARCH_DEBOUNCE_MS = 300;

const DeprecatedApiUsagePanel: FC = () => {
    const [period, setPeriod] =
        useState<DeprecatedApiUsagePeriod>(DEFAULT_PERIOD);
    const [filters, setFilters] =
        useState<DeprecatedApiUsageFilters>(EMPTY_FILTERS);
    const [sort, setSort] = useState<DeprecatedApiUsageSort>(DEFAULT_SORT);
    // Kept after closing so the drawer keeps its content while it slides out.
    const [selected, setSelected] =
        useState<DeprecatedApiUsageCredential | null>(null);
    const [isDetailOpen, detail] = useDisclosure(false);
    const [mountedAt] = useState(() => new Date());
    const health = useHealth();

    const [search] = useDebouncedValue(filters.search, SEARCH_DEBOUNCE_MS);
    const appliedFilters = useMemo(
        () => ({ ...filters, search }),
        [filters, search],
    );
    const filterOptions = useDeprecatedApiUsageFilterOptions(period);
    const credentials = useInfiniteDeprecatedApiUsageCredentials({
        period,
        filters: appliedFilters,
        sort,
        pageSize: PAGE_SIZE,
    });
    // Moves with each fetch, so times are measured from when the rows were read.
    const now = useMemo(
        () =>
            credentials.dataUpdatedAt > mountedAt.getTime()
                ? new Date(credentials.dataUpdatedAt)
                : mountedAt,
        [credentials.dataUpdatedAt, mountedAt],
    );
    const rows = useMemo(
        () => credentials.data?.pages.flatMap((page) => page.data) ?? [],
        [credentials.data],
    );

    if (credentials.isError) {
        return (
            <InlineErrorState
                message="Could not load deprecated API usage."
                onRetry={() => void credentials.refetch()}
            />
        );
    }

    const isFiltered = hasActiveFilters(filters);

    return (
        <>
            <CredentialTable
                rows={rows}
                totalResults={
                    credentials.data?.pages[0]?.pagination?.totalResults ??
                    rows.length
                }
                hasNextPage={credentials.hasNextPage ?? false}
                fetchNextPage={credentials.fetchNextPage}
                listKey={JSON.stringify([period, appliedFilters, sort])}
                now={now}
                isLoading={credentials.isLoading}
                isFetching={credentials.isFetching}
                sort={sort}
                onSortChange={setSort}
                selectedId={
                    isDetailOpen && selected ? selected.credentialId : null
                }
                onSelect={(credential) => {
                    setSelected(credential);
                    detail.open();
                }}
                emptyState={{
                    title: isFiltered ? null : 'No deprecated endpoints in use',
                    description: isFiltered
                        ? null
                        : `No deprecated endpoints were called in the last ${period} days.`,
                    search: filters.search,
                    hasActiveFilters: isFiltered,
                    onClearFilters: () => setFilters(EMPTY_FILTERS),
                }}
                topToolbar={
                    <DeprecatedApiUsageToolbar
                        filterOptions={filterOptions.data}
                        filters={filters}
                        onFiltersChange={setFilters}
                        period={period}
                        onPeriodChange={setPeriod}
                    />
                }
            />
            <UsageDetailDrawer
                credential={selected}
                opened={isDetailOpen}
                onClose={detail.close}
                filters={appliedFilters}
                period={period}
                now={now}
                serverVersion={health.data?.version ?? null}
            />
        </>
    );
};

export default DeprecatedApiUsagePanel;
