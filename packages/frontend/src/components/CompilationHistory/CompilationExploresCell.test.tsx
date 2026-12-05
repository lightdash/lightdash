import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import { CompilationExploresCell } from './CompilationExploresCell';
import {
    allUpdatedReport,
    singleSourceReport,
    sourcesReport,
} from './compilationReports.mock';

describe('CompilationExploresCell', () => {
    test('a report with sources shows the updated and the kept explores', () => {
        const { container } = renderWithProviders(
            <CompilationExploresCell report={sourcesReport} />,
        );

        expect(container).toHaveTextContent('2 updated · 2 kept');
        expect(screen.getByText('2 kept')).toHaveAttribute('data-kept', 'true');
    });

    test('a report with sources and no kept explores shows only the updated count', () => {
        renderWithProviders(
            <CompilationExploresCell report={allUpdatedReport} />,
        );

        expect(screen.getByText('4 updated')).toBeInTheDocument();
        expect(screen.queryByText(/kept/)).not.toBeInTheDocument();
    });

    test('a report without sources shows the explore count as before', () => {
        renderWithProviders(
            <CompilationExploresCell report={singleSourceReport} />,
        );

        expect(screen.getByText('3')).toBeInTheDocument();
        expect(screen.queryByText(/updated/)).not.toBeInTheDocument();
    });

    test('a report with an empty source list shows the explore count as before', () => {
        renderWithProviders(
            <CompilationExploresCell
                report={{ ...singleSourceReport, sources: [] }}
            />,
        );

        expect(screen.getByText('3')).toBeInTheDocument();
        expect(screen.queryByText(/updated/)).not.toBeInTheDocument();
    });
});
