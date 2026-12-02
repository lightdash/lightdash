import { screen } from '@testing-library/react';
import confetti from 'canvas-confetti';
import { renderWithProviders } from '../../testing/testUtils';
import { CompileFeedbackContext } from './compileFeedback';
import { CompileSaveButton } from './CompileSaveButton';

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

const renderButton = (feedback: {
    compiling: boolean;
    justCompiled: boolean;
}) =>
    renderWithProviders(
        <CompileFeedbackContext.Provider value={{ ...feedback, failure: null }}>
            <CompileSaveButton>Save and compile</CompileSaveButton>
        </CompileFeedbackContext.Provider>,
    );

describe('CompileSaveButton', () => {
    beforeEach(() => {
        vi.mocked(confetti).mockClear();
    });

    it('spins while the project compiles', () => {
        renderButton({ compiling: true, justCompiled: false });

        expect(
            screen.getByRole('button', { name: 'Save and compile' }),
        ).toHaveAttribute('data-loading');
        expect(confetti).not.toHaveBeenCalled();
    });

    it('says Compiled and throws confetti once a compile finishes', () => {
        renderButton({ compiling: false, justCompiled: true });

        expect(screen.getByRole('button', { name: 'Compiled' })).toBeVisible();
        expect(confetti).toHaveBeenCalledTimes(1);
    });
});
