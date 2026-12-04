import {
    InlineErrorType,
    type CompilationHistoryReport,
    type CompileJobSkippedSource,
} from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import { CompilationStatusCell } from './CompilationStatusCell';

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
});
