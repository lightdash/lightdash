import { screen } from '@testing-library/react';
import { type ComponentProps } from 'react';
import { renderWithProviders } from '../../testing/testUtils';
import { ConnectionTestBand } from './ConnectionTestBand';

const props: ComponentProps<typeof ConnectionTestBand> = {
    warehouseLabel: 'PostgreSQL',
    testing: false,
    results: undefined,
    errorMessage: null,
    startedAt: null,
};

describe('ConnectionTestBand', () => {
    it('shows nothing before a test has run', () => {
        renderWithProviders(<ConnectionTestBand {...props} />);

        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('names the stage that failed', () => {
        renderWithProviders(
            <ConnectionTestBand
                {...props}
                results={{
                    ok: false,
                    hops: [
                        { stage: 'resolve', status: 'ok', message: null },
                        {
                            stage: 'auth',
                            status: 'failed',
                            message: 'Permission denied (publickey)',
                        },
                        { stage: 'database', status: 'skipped', message: null },
                    ],
                }}
            />,
        );

        expect(screen.getByRole('alert')).toHaveTextContent(
            "Couldn't connect to PostgreSQL",
        );
        expect(
            screen.getByText('Key accepted: Permission denied (publickey)'),
        ).toBeInTheDocument();
    });

    it('shows when the test itself could not run', () => {
        renderWithProviders(
            <ConnectionTestBand {...props} errorMessage="Request timed out" />,
        );

        expect(
            screen.getByText("Couldn't run the connection test"),
        ).toBeInTheDocument();
        expect(screen.getByText('Request timed out')).toBeInTheDocument();
    });
});
