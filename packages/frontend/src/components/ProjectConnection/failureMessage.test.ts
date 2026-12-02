import { describe, expect, it } from 'vitest';
import { withoutRestatedFailure } from './failureMessage';

describe('withoutRestatedFailure', () => {
    it('keeps only the reason when the message repeats the title', () => {
        expect(
            withoutRestatedFailure(
                'Could not remove dbt source: the project is being compiled',
                "Couldn't remove the source",
            ),
        ).toBe('The project is being compiled');
    });

    it('drops a message that only repeats the title', () => {
        expect(
            withoutRestatedFailure(
                'Failed to load warehouse connections',
                "Couldn't load the connection list",
            ),
        ).toBeNull();
        expect(
            withoutRestatedFailure(
                'Could not load dbt sources.',
                "Couldn't load sources",
            ),
        ).toBeNull();
    });

    it('keeps a message whose failure is a different step', () => {
        expect(
            withoutRestatedFailure(
                'Could not access repository lightdash/lightdash: check the token has repo scope',
                "Couldn't add the source",
            ),
        ).toBe(
            'Could not access repository lightdash/lightdash: check the token has repo scope',
        );
        expect(
            withoutRestatedFailure(
                'Warehouse connection could not be bound: connection is being updated',
                "Couldn't switch finance to Analytics replica",
            ),
        ).toBe(
            'Warehouse connection could not be bound: connection is being updated',
        );
    });

    it('only reads a colon inside the first sentence', () => {
        const refusal =
            "Connection 'Finance' cannot be removed while content uses it. explores: orders.";
        expect(
            withoutRestatedFailure(refusal, "Couldn't remove the connection"),
        ).toBe(refusal);
    });

    it('keeps a message that adds information', () => {
        expect(
            withoutRestatedFailure(
                'A compile is already running for this project. Try again when it finishes.',
                "Couldn't start the compile",
            ),
        ).toBe(
            'A compile is already running for this project. Try again when it finishes.',
        );
        expect(
            withoutRestatedFailure(
                'Could not load sources. The token expired.',
                "Couldn't load sources",
            ),
        ).toBe('Could not load sources. The token expired.');
    });

    it('leaves messages alone under a title with no failure verb', () => {
        expect(
            withoutRestatedFailure(
                'Could not compile: missing model',
                'Compile failed',
            ),
        ).toBe('Could not compile: missing model');
    });

    it('treats an empty message as none', () => {
        expect(
            withoutRestatedFailure('  ', "Couldn't load sources"),
        ).toBeNull();
        expect(
            withoutRestatedFailure(undefined, "Couldn't load sources"),
        ).toBeNull();
    });
});
