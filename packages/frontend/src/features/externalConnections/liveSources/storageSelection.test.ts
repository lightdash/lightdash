import { describe, expect, it } from 'vitest';
import { toGooglePickerSelection } from './storageSelection';

describe('toGooglePickerSelection', () => {
    const current = {
        items: [{ id: 'a', kind: 'file' as const, name: 'a.csv' }],
    };

    it('adds the picked files to the ones already covered, each once', () => {
        expect(
            toGooglePickerSelection(
                {
                    action: 'picked',
                    docs: [
                        { id: 'a', name: 'a.csv' },
                        { id: 'b', name: 'b.xlsx' },
                    ],
                },
                current,
            ),
        ).toEqual({
            items: [
                { id: 'a', kind: 'file', name: 'a.csv' },
                { id: 'b', kind: 'file', name: 'b.xlsx' },
            ],
        });
    });

    it('changes nothing when the Picker is cancelled', () => {
        expect(toGooglePickerSelection({ action: 'cancel' }, current)).toBe(
            null,
        );
    });
});
