import {
    TABLE_LISTING_FAILED_CODE,
    WarehouseTypes,
    type ApiError,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { store } from '../store';
import { resetState, setQuoteChar } from '../store/sqlRunnerSlice';
import { Tables } from './Tables';

const MESSAGE =
    "[INSUFFICIENT_PERMISSIONS] Insufficient privileges: User does not have USE SCHEMA on Schema 'catalog_a.schema_a'. SQLSTATE: 42501";

const listingError: ApiError = {
    status: 'error',
    error: {
        name: 'WarehouseQueryError',
        statusCode: 400,
        message: MESSAGE,
        data: {
            code: TABLE_LISTING_FAILED_CODE,
            failure: {
                kind: 'missing_privilege',
                privilege: 'USE SCHEMA',
                catalog: 'catalog_a',
                schema: 'schema_a',
                message: MESSAGE,
            },
        },
    },
};

const mocks = vi.hoisted(() => ({ useTables: vi.fn(), useProject: vi.fn() }));

vi.mock('../hooks/useTables', () => ({ useTables: mocks.useTables }));

vi.mock('../../../hooks/useProject', () => ({ useProject: mocks.useProject }));

vi.mock('@tanstack/react-virtual', () => ({
    useVirtualizer: ({
        count,
        getItemKey,
    }: {
        count: number;
        getItemKey: (index: number) => string | number;
    }) => ({
        getTotalSize: () => count * 30,
        getVirtualItems: () =>
            Array.from({ length: count }, (_, index) => ({
                index,
                key: getItemKey(index),
                start: index * 30,
                size: 30,
            })),
        measureElement: () => undefined,
    }),
}));

const clickOrdersTable = async (executionProject: string | undefined) => {
    mocks.useTables.mockReturnValue({
        data: { 'models-project': { jaffle: { orders: {} } } },
        error: null,
        isLoading: false,
        isSuccess: true,
    });
    mocks.useProject.mockReturnValue({
        data: {
            warehouseConnection: {
                type: WarehouseTypes.BIGQUERY,
                project: 'models-project',
                executionProject,
            },
        },
    });
    store.dispatch(setQuoteChar('`'));
    renderWithProviders(
        <Provider store={store}>
            <Tables onRefresh={vi.fn()} />
        </Provider>,
    );
    await userEvent.click(screen.getByText('jaffle'));
    await userEvent.click(screen.getByText('orders'));
    return store.getState().sqlRunner.sql.trim();
};

describe('Tables', () => {
    beforeEach(() => {
        store.dispatch(resetState());
        window.localStorage.clear();
    });

    it('shows why tables could not be listed instead of an empty list', async () => {
        mocks.useTables.mockReturnValue({
            data: undefined,
            error: listingError,
            isLoading: false,
            isSuccess: false,
        });
        mocks.useProject.mockReturnValue({ data: undefined });
        renderWithProviders(
            <Provider store={store}>
                <Tables onRefresh={vi.fn()} />
            </Provider>,
        );

        expect(
            screen.getByText(
                "Can't list tables: the connection's user is missing USE SCHEMA on catalog_a.schema_a",
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText('No results found')).not.toBeInTheDocument();

        const details = screen.getByRole('button', { name: 'Details' });
        expect(details).toHaveAttribute('aria-expanded', 'false');
        await userEvent.click(details);
        expect(details).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText(MESSAGE)).toBeInTheDocument();
    });

    it('keeps the project on a clicked table when BigQuery runs queries in another project', async () => {
        expect(await clickOrdersTable('billing-project')).toBe(
            'SELECT * FROM `models-project`.`jaffle`.`orders`',
        );
    });

    it('inserts dataset.table when BigQuery has no separate execution project', async () => {
        expect(await clickOrdersTable(undefined)).toBe(
            'SELECT * FROM `jaffle`.`orders`',
        );
    });
});
