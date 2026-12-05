import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../testing/testUtils';
import { cliDeployReport, singleSourceReport } from './compilationReports.mock';
import { CompilationSourceCell } from './CompilationSourceCell';

const hoverDeployTarget = () =>
    fireEvent.mouseEnter(screen.getByText('to events'));

describe('CompilationSourceCell', () => {
    test('a CLI deploy with a named source names the source next to the badge', async () => {
        renderWithProviders(
            <CompilationSourceCell
                source="cli_deploy"
                report={cliDeployReport}
            />,
        );

        expect(screen.getByText('CLI Deploy')).toBeInTheDocument();
        hoverDeployTarget();
        expect(
            await screen.findByText(
                'The deploy names this source with --source.',
            ),
        ).toBeInTheDocument();
        expect(screen.getByText('CLI version 0.2108.0')).toBeInTheDocument();
    });

    test('a CLI deploy whose source the server chose says so', async () => {
        renderWithProviders(
            <CompilationSourceCell
                source="cli_deploy"
                report={{
                    ...cliDeployReport,
                    deploy: {
                        sourceName: 'events',
                        selection: 'inferred',
                        complete: true,
                    },
                    cliVersion: undefined,
                }}
            />,
        );

        hoverDeployTarget();
        expect(
            await screen.findByText(
                'The deploy names no source, so the server chooses this one.',
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText(/CLI version/)).not.toBeInTheDocument();
    });

    test('a row without a deploy source shows only the badge', () => {
        renderWithProviders(
            <CompilationSourceCell
                source="cli_deploy"
                report={singleSourceReport}
            />,
        );

        expect(screen.getByText('CLI Deploy')).toBeInTheDocument();
        expect(screen.queryByText(/^to /)).not.toBeInTheDocument();
    });
});
