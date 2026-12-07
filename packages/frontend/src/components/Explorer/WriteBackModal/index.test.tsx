import {
    DbtProjectType,
    MetricType,
    CustomDimensionType,
    DimensionType,
    BinType,
    type CustomDimension,
    type AdditionalMetric,
} from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, fireEvent, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedLightdashApi } from '../../../api';
import {
    createExplorerStore,
    explorerActions,
} from '../../../features/explorer/store';
import { mockedLightdashApi } from '../../../testing/mockedLightdashApi';
import { renderWithProviders } from '../../../testing/testUtils';
import { useIsGitProject, useSupportsCustomFieldWriteBack } from './hooks';
import { SingleItemModalContent, WriteBackModal } from './index';

const project = vi.hoisted(() => ({
    type: 'github',
    host_domain: undefined as string | undefined,
    semanticLayer: undefined as 'dbt' | 'lightdash' | undefined,
}));
vi.mock('../../../hooks/useProject', () => ({
    useProject: () => ({ data: { dbtConnection: project } }),
}));
vi.mock('../../../hooks/toaster/useToaster', () => ({
    default: () => ({ showToastSuccess: vi.fn(), showToastApiError: vi.fn() }),
}));
vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project',
}));
const sourceState = vi.hoisted(() => ({
    flagOn: false,
    ownerUuid: undefined as string | undefined,
    joinedTables: {} as Record<string, { dbtSourceUuid?: string }>,
    sources: [] as Record<string, unknown>[],
}));
vi.mock('../../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => sourceState.flagOn,
}));
vi.mock('../../../hooks/useProjectDbtSources', () => ({
    useProjectDbtSources: (projectUuid?: string) => ({
        data: projectUuid ? sourceState.sources : undefined,
        isInitialLoading: false,
    }),
}));
vi.mock('../../../hooks/useExplore', () => ({
    useExploreByProjectUuid: (exploreName?: string) => ({
        data: exploreName
            ? {
                  name: exploreName,
                  baseTable: exploreName,
                  tables: {
                      [exploreName]: { dbtSourceUuid: sourceState.ownerUuid },
                      ...sourceState.joinedTables,
                  },
              }
            : undefined,
        isInitialLoading: false,
    }),
}));
vi.mock('../../../api');
vi.mock('../../common/CodeBlock/CodeBlock', () => ({
    default: ({ code }: { code: string }) => <pre>{code}</pre>,
}));

const metric: AdditionalMetric = {
    name: 'total_amount',
    label: 'Total amount',
    table: 'orders',
    type: MetricType.SUM,
    sql: '${TABLE}.amount',
    baseDimensionName: 'amount',
};
const renderModal = (
    item: AdditionalMetric | CustomDimension = metric,
    exploreName?: string,
) =>
    renderWithProviders(
        <QueryClientProvider
            client={
                new QueryClient({
                    defaultOptions: { queries: { retry: false } },
                })
            }
        >
            <SingleItemModalContent
                handleClose={vi.fn()}
                projectUuid="project"
                item={item}
                exploreName={exploreName}
            />
        </QueryClientProvider>,
    );

beforeEach(() => {
    vi.clearAllMocks();
    sourceState.flagOn = false;
    sourceState.ownerUuid = undefined;
    sourceState.joinedTables = {};
    sourceState.sources = [];
    project.type = DbtProjectType.GITHUB;
    project.host_domain = undefined;
    project.semanticLayer = undefined;
});

describe('custom field writeback modal', () => {
    it('allows a metric submission without requesting a dimension preview', () => {
        renderModal();
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(
            screen.queryByText('Generating warehouse-aware preview...'),
        ).not.toBeInTheDocument();
    });

    it.each([
        [DbtProjectType.GITHUB, undefined, true, undefined],
        [DbtProjectType.GITHUB, undefined, true, 'lightdash'],
        [DbtProjectType.GITLAB, undefined, true, undefined],
        [DbtProjectType.BITBUCKET, undefined, true, undefined],
        [DbtProjectType.BITBUCKET, ' BITBUCKET.ORG. ', true, undefined],
        [DbtProjectType.BITBUCKET, 'bitbucket.internal', false, undefined],
        [DbtProjectType.BITBUCKET, 'bitbucket.org.evil.test', false, undefined],
        [DbtProjectType.DBT, undefined, false, undefined],
    ] as const)(
        'allows %s on host %s: %s',
        (type, host, supported, semanticLayer) => {
            project.type = type;
            project.host_domain = host;
            project.semanticLayer = semanticLayer;
            renderModal();
            const button = screen.getByRole('button', {
                name: 'Open Pull Request',
            });
            if (supported) {
                expect(button).toBeEnabled();
            } else {
                expect(button).toBeDisabled();
            }
        },
    );

    it('does not enable Source Editor or ContentAsCode through the generic Git hook', () => {
        project.type = DbtProjectType.BITBUCKET;
        const { result } = renderHook(() => ({
            customFields: useSupportsCustomFieldWriteBack('project'),
            genericGit: useIsGitProject('project'),
        }));
        expect(result.current).toEqual({
            customFields: true,
            genericGit: false,
        });
    });

    it('submits a Bitbucket metric and displays the returned pull request link', async () => {
        project.type = DbtProjectType.BITBUCKET;
        const prUrl = 'https://bitbucket.org/workspace/jaffle/pull-requests/7';
        mockedLightdashApi.mockResolvedValue({
            prUrl,
            prTitle: 'Add metric',
        });
        vi.spyOn(window, 'open').mockImplementation(() => null);
        renderModal();
        fireEvent.click(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        );
        await waitFor(() =>
            expect(screen.getByRole('link', { name: '#7' })).toHaveAttribute(
                'href',
                prUrl,
            ),
        );
        expect(sharedLightdashApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project/git-integration/pull-requests/custom-metrics',
                method: 'POST',
                body: JSON.stringify({ customMetrics: [metric] }),
            }),
        );
        vi.restoreAllMocks();
    });

    it('waits for the warehouse-aware dimension preview before permitting submission', async () => {
        project.type = DbtProjectType.BITBUCKET;
        const dimension: CustomDimension = {
            id: 'amount',
            name: 'Amount',
            table: 'orders',
            type: CustomDimensionType.SQL,
            dimensionType: DimensionType.NUMBER,
            sql: '${orders.amount}',
        };
        mockedLightdashApi.mockResolvedValue({
            yaml: 'amount: test-preview',
        });
        renderModal(dimension);
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeDisabled();
        await waitFor(() =>
            expect(
                screen.getByRole('button', { name: 'Open Pull Request' }),
            ).toBeEnabled(),
        );
        expect(sharedLightdashApi).toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project/git-integration/pull-requests/custom-dimensions/preview',
                body: JSON.stringify({ customDimensions: [dimension] }),
            }),
        );
        expect(screen.getByText('amount: test-preview')).toBeVisible();
    });

    it.each([true, false])(
        'includes the current explore in both dimension requests when the flag is %s',
        async (flagEnabled) => {
            sourceState.flagOn = flagEnabled;
            const dimension: CustomDimension = {
                id: 'double_amount',
                name: 'Double amount',
                table: 'orders',
                type: CustomDimensionType.SQL,
                dimensionType: DimensionType.NUMBER,
                sql: '${payments.amount} * 2',
            };
            mockedLightdashApi
                .mockResolvedValueOnce({ yaml: 'double_amount: test-preview' })
                .mockResolvedValueOnce({
                    prUrl: 'https://example.com/pull/1',
                    prTitle: 'Add dimension',
                });
            const open = vi
                .spyOn(window, 'open')
                .mockImplementation(() => null);
            try {
                const store = createExplorerStore();
                store.dispatch(explorerActions.setTableName('payments'));
                store.dispatch(
                    explorerActions.toggleWriteBackModal({
                        items: [dimension],
                    }),
                );
                renderWithProviders(
                    <QueryClientProvider client={new QueryClient()}>
                        <Provider store={store}>
                            <WriteBackModal />
                        </Provider>
                    </QueryClientProvider>,
                );
                const button = screen.getByRole('button', {
                    name: 'Open Pull Request',
                });
                await waitFor(() => expect(button).toBeEnabled());
                fireEvent.click(button);
                await waitFor(() => expect(open).toHaveBeenCalledOnce());

                const body = JSON.stringify({
                    customDimensions: [dimension],
                    exploreName: flagEnabled ? 'payments' : undefined,
                });
                for (const endpoint of [
                    'custom-dimensions/preview',
                    'custom-dimensions',
                ]) {
                    expect(sharedLightdashApi).toHaveBeenCalledWith(
                        expect.objectContaining({
                            url: `/projects/project/git-integration/pull-requests/${endpoint}`,
                            body,
                        }),
                    );
                }
            } finally {
                open.mockRestore();
            }
        },
    );

    it('enables a bulk metric submission after selecting metrics without a dimension preview', () => {
        project.type = DbtProjectType.BITBUCKET;
        const store = createExplorerStore();
        store.dispatch(
            explorerActions.toggleWriteBackModal({
                items: [
                    metric,
                    { ...metric, name: 'other', label: 'Other amount' },
                ],
            }),
        );
        renderWithProviders(
            <QueryClientProvider client={new QueryClient()}>
                <Provider store={store}>
                    <WriteBackModal />
                </Provider>
            </QueryClientProvider>,
        );
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeDisabled();
        fireEvent.click(screen.getByText('Total amount'));
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
        expect(sharedLightdashApi).not.toHaveBeenCalled();
    });

    it('keeps unsupported fixed-number bins disabled without requesting a preview', () => {
        project.type = DbtProjectType.BITBUCKET;
        renderModal({
            id: 'amount_bin',
            name: 'Amount bin',
            table: 'orders',
            type: CustomDimensionType.BIN,
            binType: BinType.FIXED_NUMBER,
            binNumber: 5,
            dimensionId: 'orders_amount',
        });
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeDisabled();
        expect(sharedLightdashApi).not.toHaveBeenCalled();
    });
});

describe('custom field writeback modal for a source that owns the explore', () => {
    const pgOrders = {
        projectDbtSourceUuid: 'pg-orders-uuid',
        name: 'pg_orders',
        isPrimary: false,
        precedence: 1,
        type: DbtProjectType.GITHUB,
        repository: 'acme/analytics',
        branch: 'main',
        projectSubPath: '/',
        hasCredentialError: false,
    };
    const dimension: CustomDimension = {
        id: 'amount',
        name: 'Amount',
        table: 'orders',
        type: CustomDimensionType.SQL,
        dimensionType: DimensionType.NUMBER,
        sql: '${orders.amount}',
    };

    beforeEach(() => {
        sourceState.flagOn = true;
        sourceState.ownerUuid = pgOrders.projectDbtSourceUuid;
        sourceState.sources = [pgOrders];
        project.type = DbtProjectType.NONE;
    });

    it('opens a pull request for a metric in a git source of a project with no dbt connection', () => {
        renderModal(metric, 'orders');

        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
        expect(
            screen.getByText(/source "pg_orders" \(acme\/analytics\)/),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(/your project's git repository/),
        ).not.toBeInTheDocument();
    });

    it('shows native metric YAML for an additional Bitbucket source', () => {
        sourceState.sources = [
            {
                ...pgOrders,
                type: DbtProjectType.BITBUCKET,
                semanticLayer: 'lightdash',
            },
        ];
        renderModal(metric, 'orders');

        expect(screen.getByText(/sql: \$\{TABLE\}\.amount/)).toBeVisible();
        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
    });

    it('opens a pull request for a dimension in a git source and shows a preview error as an error', async () => {
        mockedLightdashApi.mockRejectedValue({
            status: 'error',
            error: {
                name: 'ParameterError',
                statusCode: 400,
                message: 'Invalid personal access token for GitHub project',
            },
        });
        renderModal(dimension, 'orders');

        const message = await screen.findByText(
            'Invalid personal access token for GitHub project',
        );
        expect(message.closest('pre')).toBeNull();
        expect(
            screen.getByText(/source "pg_orders" \(acme\/analytics\)/),
        ).toBeInTheDocument();
    });

    it('disables the pull request when the owning source is not in git', () => {
        project.type = DbtProjectType.GITHUB;
        sourceState.sources = [
            { ...pgOrders, type: DbtProjectType.DBT, repository: null },
        ];
        renderModal(metric, 'orders');

        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeDisabled();
    });

    it('behaves as today when the owner is the first source', () => {
        project.type = DbtProjectType.GITHUB;
        sourceState.sources = [{ ...pgOrders, isPrimary: true }];
        renderModal(metric, 'orders');

        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
        expect(
            screen.getByText(/your project's git repository/),
        ).toBeInTheDocument();
    });

    it('behaves as today when the flag is off', () => {
        sourceState.flagOn = false;
        renderModal(metric, 'orders');

        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeDisabled();
        expect(
            screen.getByText(/your project's git repository/),
        ).toBeInTheDocument();
    });

    describe('a field on a table that another source owns', () => {
        const manifestOrders = {
            ...pgOrders,
            projectDbtSourceUuid: 'manifest-orders-uuid',
            name: 'manifest_orders',
            type: DbtProjectType.MANIFEST,
            repository: null,
        };
        const crmCustomers = {
            ...pgOrders,
            projectDbtSourceUuid: 'crm-customers-uuid',
            name: 'crm_customers',
            repository: 'acme/crm',
        };
        const customersMetric: AdditionalMetric = {
            ...metric,
            name: 'customer_count',
            label: 'Customer count',
            table: 'customers',
        };

        const renderMany = (items: AdditionalMetric[]) => {
            const store = createExplorerStore();
            store.dispatch(explorerActions.setTableName('orders'));
            store.dispatch(explorerActions.toggleWriteBackModal({ items }));
            renderWithProviders(
                <QueryClientProvider client={new QueryClient()}>
                    <Provider store={store}>
                        <WriteBackModal />
                    </Provider>
                </QueryClientProvider>,
            );
        };

        it('opens a pull request in the repository of the source that owns the field table', () => {
            sourceState.sources = [pgOrders, crmCustomers];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: crmCustomers.projectDbtSourceUuid,
                },
            };
            renderModal(customersMetric, 'orders');

            expect(
                screen.getByText(/source "crm_customers" \(acme\/crm\)/),
            ).toBeInTheDocument();
            expect(
                screen.queryByText(/source "pg_orders"/),
            ).not.toBeInTheDocument();
        });

        it('allows a pull request when only the explore base table is in a source with no write-back', () => {
            sourceState.ownerUuid = manifestOrders.projectDbtSourceUuid;
            sourceState.sources = [manifestOrders, crmCustomers];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: crmCustomers.projectDbtSourceUuid,
                },
            };
            renderModal(customersMetric, 'orders');

            expect(
                screen.getByRole('button', { name: 'Open Pull Request' }),
            ).toBeEnabled();
        });

        it('disables the pull request when the field table is in a source with no write-back', () => {
            sourceState.sources = [pgOrders, manifestOrders];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: manifestOrders.projectDbtSourceUuid,
                },
            };
            renderModal(customersMetric, 'orders');

            expect(
                screen.getByRole('button', { name: 'Open Pull Request' }),
            ).toBeDisabled();
        });

        it('disables the pull request and says why when the selected fields come from two sources', async () => {
            sourceState.sources = [pgOrders, crmCustomers];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: crmCustomers.projectDbtSourceUuid,
                },
            };
            renderMany([metric, customersMetric]);
            fireEvent.click(screen.getByText('Total amount'));
            fireEvent.click(screen.getByText('Customer count'));

            const button = screen.getByRole('button', {
                name: 'Open Pull Request',
            });
            expect(button).toBeDisabled();
            fireEvent.mouseEnter(button.parentElement!);
            expect(
                await screen.findByText(
                    'Fields from more than one source cannot go in one pull request. Select the fields of one source.',
                ),
            ).toBeInTheDocument();
        });

        it('names no single repository in the heading when the selected fields come from two sources', () => {
            sourceState.sources = [pgOrders, crmCustomers];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: crmCustomers.projectDbtSourceUuid,
                },
            };
            renderMany([metric, customersMetric]);
            fireEvent.click(screen.getByText('Total amount'));
            fireEvent.click(screen.getByText('Customer count'));

            expect(
                screen.getByText(
                    'Create a pull request in the repository of one source for the following metrics',
                ),
            ).toBeInTheDocument();
            expect(
                screen.queryByText(/your project's git repository/),
            ).not.toBeInTheDocument();
            expect(screen.queryByText(/source "pg_orders"/)).toBeNull();
            expect(screen.queryByText(/source "crm_customers"/)).toBeNull();
        });

        it('names the repository of the selected fields', () => {
            sourceState.sources = [pgOrders, crmCustomers];
            sourceState.joinedTables = {
                customers: {
                    dbtSourceUuid: crmCustomers.projectDbtSourceUuid,
                },
            };
            renderMany([metric, customersMetric]);
            fireEvent.click(screen.getByText('Customer count'));

            expect(
                screen.getByRole('button', { name: 'Open Pull Request' }),
            ).toBeEnabled();
            expect(
                screen.getByText(/source "crm_customers" \(acme\/crm\)/),
            ).toBeInTheDocument();
        });
    });

    it('opens a pull request for several metrics in a git source', () => {
        const store = createExplorerStore();
        store.dispatch(explorerActions.setTableName('orders'));
        store.dispatch(
            explorerActions.toggleWriteBackModal({
                items: [
                    metric,
                    { ...metric, name: 'other', label: 'Other amount' },
                ],
            }),
        );
        renderWithProviders(
            <QueryClientProvider client={new QueryClient()}>
                <Provider store={store}>
                    <WriteBackModal />
                </Provider>
            </QueryClientProvider>,
        );
        fireEvent.click(screen.getByText('Total amount'));

        expect(
            screen.getByRole('button', { name: 'Open Pull Request' }),
        ).toBeEnabled();
        expect(
            screen.getByText(/source "pg_orders" \(acme\/analytics\)/),
        ).toBeInTheDocument();
    });
});
