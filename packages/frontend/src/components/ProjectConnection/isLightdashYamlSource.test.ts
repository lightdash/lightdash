import { isLightdashYamlSource } from './isLightdashYamlSource';

describe('isLightdashYamlSource', () => {
    it('reads the format of an additional source from the source', () => {
        expect(
            isLightdashYamlSource(
                { isPrimary: false, semanticLayer: 'lightdash' },
                false,
            ),
        ).toBe(true);
        expect(
            isLightdashYamlSource(
                { isPrimary: false, semanticLayer: 'dbt' },
                true,
            ),
        ).toBe(false);
    });

    it('falls back to the project connection for the first source', () => {
        expect(isLightdashYamlSource({ isPrimary: true }, true)).toBe(true);
        expect(isLightdashYamlSource({ isPrimary: true }, false)).toBe(false);
        expect(isLightdashYamlSource({ isPrimary: false }, true)).toBe(false);
    });
});
