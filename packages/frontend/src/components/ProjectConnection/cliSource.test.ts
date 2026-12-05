import { describe, expect, it } from 'vitest';
import { cliDeployCommand } from './cliSource';

describe('cliDeployCommand', () => {
    it('shows a valid name', () => {
        expect(cliDeployCommand('  cli_models ')).toBe(
            'lightdash deploy --source cli_models',
        );
    });

    it.each(['', '   ', 'scout-qa-cli', 'has space', 'a__b', 'x'.repeat(65)])(
        'shows the placeholder for the invalid name %j',
        (name) => {
            expect(cliDeployCommand(name)).toBe(
                'lightdash deploy --source <name>',
            );
        },
    );
});
