import { describe, expect, it } from 'vitest';
import {
    getLabelParameterWarning,
    replaceLabelParameter,
} from './labelParameterWarning';

describe('label parameter warnings', () => {
    it('suggests a unique match for a transposition after a valid token', () => {
        expect(
            getLabelParameterWarning(
                '${ld.parameters.metric} by ${lightdash.parameters.regoin}',
                ['metric', 'region'],
            ),
        ).toEqual({ name: 'regoin', suggestion: 'region' });
    });

    it('ignores unfinished references, date zoom and valid scoped parameters', () => {
        expect(
            getLabelParameterWarning(
                '${orders_date.granularity} ${ld.parameters.orders.date} ${ld.parameters.reg',
                ['orders.date'],
            ),
        ).toBeNull();
    });

    it.each([
        ['city', ['cities', 'metric']],
        ['reg', ['red', 'rep']],
        ['region', []],
    ] as const)('does not guess for %s', (name, names) => {
        expect(
            getLabelParameterWarning(`\${ld.parameters.${name}}`, [...names]),
        ).toEqual({ name, suggestion: null });
    });

    it('only replaces matching references and keeps each prefix intact', () => {
        expect(
            replaceLabelParameter(
                'regoin ${ld.parameters.regoin} / ${lightdash.parameters.regoin} / ${ld.parameters.orders.regoin}',
                'regoin',
                'region',
            ),
        ).toBe(
            'regoin ${ld.parameters.region} / ${lightdash.parameters.region} / ${ld.parameters.orders.regoin}',
        );
    });
});
