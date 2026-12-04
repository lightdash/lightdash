import {
    cleanColorArray,
    createColorFromRange,
    getColorFromRange,
    getInvalidHexColors,
    isHexCodeColor,
} from './colors';

describe('isHexCodeColor', () => {
    it('should return true for valid 3-digit hex colors', () => {
        const validColors = ['#123', '#abc', '#ABC', '#f00', '#0F0', '#00f'];

        validColors.forEach((color) => {
            expect(isHexCodeColor(color)).toBe(true);
        });
    });

    it('should return true for valid 6-digit hex colors', () => {
        const validColors = [
            '#123456',
            '#abcdef',
            '#ABCDEF',
            '#ff0000',
            '#00FF00',
            '#0000ff',
        ];

        validColors.forEach((color) => {
            expect(isHexCodeColor(color)).toBe(true);
        });
    });

    it('should return false for invalid hex colors', () => {
        const invalidColors = [
            'red', // named color
            '#1234', // 4 digits
            '#12345', // 5 digits
            '#1234567', // 7 digits
            '123456', // missing #
            '#12345g', // invalid character
            '#GHIJKL', // invalid characters
            'rgb(255,0,0)', // rgb format
            'rgba(255,0,0,0.5)', // rgba format
            '#', // just the hash
            '', // empty string
            ' #123456', // leading space
            '#123456 ', // trailing space
        ];

        invalidColors.forEach((color) => {
            expect(isHexCodeColor(color)).toBe(false);
        });
    });
});

describe('getInvalidHexColors', () => {
    it('should return an empty array when all colors are valid', () => {
        const validColors = ['#123', '#456789', '#abc', '#def012'];

        expect(getInvalidHexColors(validColors)).toEqual([]);
    });

    it('should return an array of invalid colors', () => {
        const mixedColors = ['#123', 'red', '#456789', '#12', 'blue'];
        const expectedInvalidColors = ['red', '#12', 'blue'];

        expect(getInvalidHexColors(mixedColors)).toEqual(expectedInvalidColors);
    });

    it('should return all colors when all are invalid', () => {
        const invalidColors = ['red', 'green', 'blue'];

        expect(getInvalidHexColors(invalidColors)).toEqual(invalidColors);
    });

    it('should handle an empty array', () => {
        expect(getInvalidHexColors([])).toEqual([]);
    });
});

describe('cleanColorArray', () => {
    it('should trim whitespace from color strings', () => {
        const colorsWithWhitespace = [' #123 ', '  #456789', '#abc  '];
        const expectedCleanedColors = ['#123', '#456789', '#abc'];

        expect(cleanColorArray(colorsWithWhitespace)).toEqual(
            expectedCleanedColors,
        );
    });

    it('should filter out empty strings', () => {
        const colorsWithEmpty = ['#123', '', '  ', '#456789'];
        const expectedCleanedColors = ['#123', '#456789'];

        expect(cleanColorArray(colorsWithEmpty)).toEqual(expectedCleanedColors);
    });

    it('should handle an array with only empty strings', () => {
        const onlyEmptyStrings = ['', '  ', '   '];

        expect(cleanColorArray(onlyEmptyStrings)).toEqual([]);
    });

    it('should handle an empty array', () => {
        expect(cleanColorArray([])).toEqual([]);
    });

    it('should preserve invalid hex colors (validation is not its responsibility)', () => {
        const mixedColors = [' #123 ', 'red', '  #456789', 'blue  '];
        const expectedCleanedColors = ['#123', 'red', '#456789', 'blue'];

        expect(cleanColorArray(mixedColors)).toEqual(expectedCleanedColors);
    });
});

describe('getColorFromRange', () => {
    const whiteToRed = { start: '#ffffff', end: '#ff0000' };
    const greenToBlue = { start: '#00ff00', end: '#0000ff' };
    const range = { min: 0, max: 200 };
    // Colours the table and exports showed before gradients were reused
    const cases = [
        [100, whiteToRed, '#ff8080'],
        [100, greenToBlue, '#008080'],
        [50, whiteToRed, '#ffbfbf'],
        [100, { start: 'red', end: '#0000ff' }, undefined],
    ] as const;

    it('gives each gradient its colour whatever was asked before', () => {
        expect(
            cases.map(([value, colors]) =>
                getColorFromRange(value, colors, range),
            ),
        ).toEqual(cases.map(([, , color]) => color));
    });

    it('gives the same colours from separate per-export builders', () => {
        const builders = [createColorFromRange(), createColorFromRange()];
        builders.forEach((colorFromRange) =>
            expect(
                cases.map(([value, colors]) =>
                    colorFromRange(value, colors, range),
                ),
            ).toEqual(cases.map(([, , color]) => color)),
        );
    });
});
