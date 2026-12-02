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
    disabled: false,
    onTest: () => {},
};

describe('ConnectionTestBand', () => {
    it('invites a test before one has run', () => {
        renderWithProviders(<ConnectionTestBand {...props} />);

        expect(
            screen.getByText('Test that Lightdash can reach PostgreSQL'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Test connection' }),
        ).toBeEnabled();
    });

    it('names the stage that failed and offers another test', () => {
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
        expect(
            screen.getByRole('button', { name: 'Test again' }),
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
