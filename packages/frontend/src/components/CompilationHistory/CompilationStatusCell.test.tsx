import {
    InlineErrorType,
    type CompilationHistoryReport,
    type CompileJobSkippedSource,
} from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import { CompilationStatusCell } from './CompilationStatusCell';
import classes from './CompilationStatusCell.module.css';

const cleanReport: CompilationHistoryReport = {
    totalExploresCount: 2,
    successfulExploresCount: 2,
    errorExploresCount: 0,
    metricsCount: 3,
    dimensionsCount: 5,
    exploresWithErrors: [],
    baseTableNames: ['orders', 'customers'],
};

const financeSkipped: CompileJobSkippedSource = {
    kind: 'source',
    name: 'Finance models',
    message:
        'Source "Finance models" failed: could not parse, list models, or validate the manifest; kept its 2 explores from the last successful refresh.',
};

const marketingSkipped: CompileJobSkippedSource = {
    kind: 'source',
    name: 'Marketing models',
    message:
        'Source "Marketing models" failed: could not load the repository or install dbt packages; kept its 1 explores from the last successful refresh.',
};

const warehouseSkipped: CompileJobSkippedSource = {
    kind: 'connection',
    name: 'Finance warehouse',
    message:
        'Connection "Finance warehouse" failed to compile, so its previous explores are kept.',
};

const hoverStatus = () =>
    fireEvent.mouseEnter(screen.getByTestId('compilation-status'));

describe('CompilationStatusCell', () => {
    test('a clean refresh shows the success state and no skipped count', async () => {
        renderWithProviders(<CompilationStatusCell report={cleanReport} />);

        expect(screen.queryByText(/skipped/)).not.toBeInTheDocument();
        hoverStatus();
        expect(
            await screen.findByText('Compilation successful'),
        ).toBeInTheDocument();
    });

    test('an old report with an empty skipped list shows the success state', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{ ...cleanReport, skippedSources: [] }}
            />,
        );

        expect(screen.queryByText(/skipped/)).not.toBeInTheDocument();
        hoverStatus();
        expect(
            await screen.findByText('Compilation successful'),
        ).toBeInTheDocument();
    });

    test('a refresh that skipped one source shows a warning with the count and the message', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{ ...cleanReport, skippedSources: [financeSkipped] }}
            />,
        );

        expect(screen.queryByText(/skipped/)).not.toBeInTheDocument();
        expect(screen.getByTestId('compilation-status')).toHaveAttribute(
            'data-status',
            'warning',
        );
        hoverStatus();
        expect(await screen.findByText('1 source skipped')).toBeInTheDocument();
        expect(screen.getByText(financeSkipped.message)).toBeInTheDocument();
        expect(
            screen.queryByText('Compilation successful'),
        ).not.toBeInTheDocument();
    });

    test('a refresh that skipped two sources counts both and lists each message', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [financeSkipped, marketingSkipped],
                }}
            />,
        );

        hoverStatus();
        expect(
            await screen.findByText('2 sources skipped'),
        ).toBeInTheDocument();
        expect(screen.getByText(financeSkipped.message)).toBeInTheDocument();
        expect(screen.getByText(marketingSkipped.message)).toBeInTheDocument();
    });

    test('a skipped warehouse connection is counted as a connection', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [financeSkipped, warehouseSkipped],
                }}
            />,
        );

        hoverStatus();
        expect(
            await screen.findByText('1 source and 1 connection skipped'),
        ).toBeInTheDocument();
        expect(screen.getByText(warehouseSkipped.message)).toBeInTheDocument();
    });

    test('a refresh with model errors and a skipped source keeps the error state and lists both', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    successfulExploresCount: 1,
                    errorExploresCount: 1,
                    exploresWithErrors: [
                        {
                            name: 'payments',
                            label: 'Payments',
                            errors: [
                                {
                                    type: InlineErrorType.METADATA_PARSE_ERROR,
                                    message: 'Unknown column amount',
                                },
                            ],
                        },
                    ],
                    skippedSources: [financeSkipped],
                }}
            />,
        );

        expect(screen.getByTestId('compilation-status')).toHaveAttribute(
            'data-status',
            'error',
        );
        hoverStatus();
        expect(
            await screen.findByText('payments (Unknown column amount)'),
        ).toBeInTheDocument();
        expect(screen.getByText('1 source skipped')).toBeInTheDocument();
        expect(screen.getByText(financeSkipped.message)).toBeInTheDocument();
    });
    test('a refresh whose only warnings are connection warnings shows a warning and lists them', async () => {
        const conflict =
            'Config key "spotlight.default_visibility" is set by more than one source. The first source wins.';
        renderWithProviders(
            <CompilationStatusCell
                report={{ ...cleanReport, connectionWarnings: [conflict] }}
            />,
        );

        expect(screen.getByTestId('compilation-status')).toHaveAttribute(
            'data-status',
            'warning',
        );
        hoverStatus();
        expect(await screen.findByText(conflict)).toBeInTheDocument();
        expect(
            screen.queryByText('Compilation successful'),
        ).not.toBeInTheDocument();
    });

    test('a skipped source message that is also a connection warning shows once', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [financeSkipped],
                    connectionWarnings: [financeSkipped.message],
                }}
            />,
        );

        hoverStatus();
        expect(await screen.findByText('1 source skipped')).toBeInTheDocument();
        expect(screen.getAllByText(financeSkipped.message)).toHaveLength(1);
    });

    test('the details have a maximum height and scroll', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{ ...cleanReport, skippedSources: [financeSkipped] }}
            />,
        );

        hoverStatus();
        const details = await screen.findByTestId('compilation-status-details');
        expect(details.closest('.mantine-ScrollArea-root')).not.toBeNull();
        expect(details.closest('[style*="max-height"]')).not.toBeNull();
    });

    test('equal lines of a message each show once without a key warning', async () => {
        const consoleError = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined);
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [
                        {
                            ...financeSkipped,
                            message: 'Source failed.\nretry\nretry',
                        },
                    ],
                }}
            />,
        );

        hoverStatus();
        expect(await screen.findAllByText('retry')).toHaveLength(2);
        expect(
            consoleError.mock.calls.some((call) =>
                String(call[0]).includes('same key'),
            ),
        ).toBe(false);
        consoleError.mockRestore();
    });

    test('a refresh with model errors only lists each error on its own line', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    successfulExploresCount: 0,
                    errorExploresCount: 2,
                    exploresWithErrors: [
                        {
                            name: 'payments',
                            label: 'Payments',
                            errors: [
                                {
                                    type: InlineErrorType.METADATA_PARSE_ERROR,
                                    message: 'Unknown column amount',
                                },
                            ],
                        },
                        {
                            name: 'refunds',
                            label: 'Refunds',
                            errors: [
                                {
                                    type: InlineErrorType.METADATA_PARSE_ERROR,
                                    message: 'Unknown column reason',
                                },
                            ],
                        },
                    ],
                }}
            />,
        );

        expect(screen.getByTestId('compilation-status')).toHaveAttribute(
            'data-status',
            'error',
        );
        hoverStatus();
        expect(
            await screen.findByText('payments (Unknown column amount)'),
        ).toBeInTheDocument();
        expect(
            screen.getByText('refunds (Unknown column reason)'),
        ).toBeInTheDocument();
    });

    test('a word that cannot break wraps inside the details and the scrollbar keeps its own space', async () => {
        const longBranch = `release/${'x'.repeat(90)}`;
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [
                        {
                            ...financeSkipped,
                            message: `Could not find remote branch ${longBranch}`,
                        },
                    ],
                }}
            />,
        );

        hoverStatus();
        const details = await screen.findByTestId('compilation-status-details');
        expect(details).toHaveClass(classes.details);
        expect(details.closest('[data-offset-scrollbars="y"]')).not.toBeNull();
    });

    test.each([false, true])(
        'counts explores with warnings and shows names when enabled (%s)',
        async (showWarningExploreNames) => {
            renderWithProviders(
                <CompilationStatusCell
                    showWarningExploreNames={showWarningExploreNames}
                    report={{
                        ...cleanReport,
                        strategy: 'individual_sources',
                        warningCount: 3,
                        warningExploreCount: 2,
                        exploresWithWarnings: [
                            {
                                name: 'customer_revenue',
                                warnings: [
                                    {
                                        type: InlineErrorType.FIELD_ERROR,
                                        message:
                                            'Metric "revenue" failed to compile',
                                    },
                                ],
                            },
                        ],
                    }}
                />,
            );

            expect(screen.getByTestId('compilation-status')).toHaveAttribute(
                'data-status',
                'warning',
            );
            hoverStatus();
            expect(
                await screen.findByText('2 explores have warnings'),
            ).toBeInTheDocument();
            if (showWarningExploreNames)
                expect(
                    screen.getByText('customer_revenue'),
                ).toBeInTheDocument();
            else
                expect(
                    screen.queryByText('customer_revenue'),
                ).not.toBeInTheDocument();
            expect(
                screen.queryByText('Compilation successful'),
            ).not.toBeInTheDocument();
        },
    );

    test('one explore with warnings is counted in the singular next to a skipped source', async () => {
        renderWithProviders(
            <CompilationStatusCell
                report={{
                    ...cleanReport,
                    skippedSources: [financeSkipped],
                    warningCount: 1,
                    warningExploreCount: 1,
                }}
            />,
        );

        hoverStatus();
        expect(await screen.findByText('1 source skipped')).toBeInTheDocument();
        expect(screen.getByText('1 explore has warnings')).toBeInTheDocument();
    });
});
