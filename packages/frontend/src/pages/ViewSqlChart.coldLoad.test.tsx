import { ChartKind, DimensionType } from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { type PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';
import { getSqlChartPivotChartData } from '../features/queryRunner/sqlRunnerPivotQueries';
import ViewSqlChartPage from './ViewSqlChart';

const later = <T,>(value: T) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(value), 10));

vi.mock('react-router', () => ({ useParams: () => ({ slug: 'sql-chart' }) }));
vi.mock('react-redux', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    Provider: ({ children }: PropsWithChildren) => children,
}));
vi.mock('../features/sqlRunner/store', () => ({ store: {} }));
const picks = vi.hoisted(() => ({}));
vi.mock('../features/sqlRunner/store/hooks', () => ({
    useAppDispatch: () => vi.fn(),
    useAppSelector: () => picks,
}));
vi.mock('../hooks/useProjectUuid', () => ({ useProjectUuid: () => 'project' }));
vi.mock('../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi:
        () =>
        ({ url }: { url: string }) =>
            later(
                url.includes('/parameters')
                    ? {
                          as_of: {
                              label: 'As of',
                              type: 'date',
                              default_from_dimension: {
                                  model: 'orders',
                                  dimension: 'order_date',
                                  aggregate: 'max',
                              },
                          },
                      }
                    : {
                          savedSqlUuid: 'uuid',
                          sql: 'select ${ld.parameters.as_of}',
                          config: { type: ChartKind.TABLE },
                          name: 'Chart',
                      },
            ),
}));
vi.mock('../hooks/useFieldValues', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getFieldValueAggregateAsync: () =>
        later({ value: '2026-03-04', type: DimensionType.DATE }),
}));
vi.mock('../features/queryRunner/sqlRunnerPivotQueries', () => ({
    getSqlChartPivotChartData: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../hooks/useQueryRetry', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useQueryRetryConfig: () => ({ retry: false }),
}));
vi.mock('../hooks/appearance/useProjectColorPalette', () => ({
    useProjectColorPalette: () => ({ data: undefined }),
}));
vi.mock('../features/parameters', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    Parameters: () => null,
}));
vi.mock('../components/common/Page/Page', () => ({
    default: ({ children }: PropsWithChildren) => children,
}));
vi.mock('../features/sqlRunner/components/Header', () => ({
    Header: () => null,
}));

it('asks for results once on a cold load, with the looked-up value', async () => {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MantineProvider>
                <ViewSqlChartPage />
            </MantineProvider>
        </QueryClientProvider>,
    );
    await waitFor(() => expect(getSqlChartPivotChartData).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(getSqlChartPivotChartData).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getSqlChartPivotChartData).mock.calls[0][1]).toMatchObject(
        { parameters: { as_of: '2026-03-04' } },
    );
});
