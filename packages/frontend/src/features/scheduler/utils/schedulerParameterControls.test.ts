import { type DashboardParameterControl } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getDeliveryControlValue,
    getDeliveryParameterSeed,
    setDeliveryControlValue,
} from './schedulerParameterControls';

const control = (
    id: string,
    value: string | null,
): DashboardParameterControl => ({
    id,
    label: id,
    value,
    valueType: { type: 'string', multiple: false },
    parameters: { region: { only: [`tile-${id}`] } },
});
const controls = [control('a', 'EU'), control('b', 'EU')];
const none = { parameters: undefined, parameterControlValues: undefined };

describe('setDeliveryControlValue', () => {
    it('gives two controls on one parameter their own values', () => {
        const values = setDeliveryControlValue(
            controls,
            setDeliveryControlValue(controls, none, 'a', 'US'),
            'b',
            'APAC',
        );
        expect(values).toEqual({
            parameters: undefined,
            parameterControlValues: { a: 'US', b: 'APAC' },
        });
        expect(getDeliveryControlValue(controls[0], values)).toBe('US');
        expect(getDeliveryControlValue(controls[1], values)).toBe('APAC');
    });

    it('keeps only the values that differ from the saved ones, and reset removes the entry', () => {
        const changed = setDeliveryControlValue(controls, none, 'a', 'US');
        expect(setDeliveryControlValue(controls, changed, 'a', 'EU')).toEqual(
            none,
        );
        expect(
            setDeliveryControlValue(controls, changed, 'a', undefined),
        ).toEqual(none);
    });

    it('an edit beats the value by name on that control only, which stays for the others', () => {
        const byName = {
            parameters: { region: 'UK', other: 'x' },
            parameterControlValues: undefined,
        };
        expect(getDeliveryControlValue(controls[0], byName)).toBe('UK');
        const edited = setDeliveryControlValue(controls, byName, 'a', 'US');
        expect(edited).toEqual({
            parameters: { region: 'UK', other: 'x' },
            parameterControlValues: { a: 'US' },
        });
        expect(getDeliveryControlValue(controls[0], edited)).toBe('US');
        expect(getDeliveryControlValue(controls[1], edited)).toBe('UK');
    });

    it('reset removes the entry, so the value by name shows as on the dashboard', () => {
        const saved = [{ ...control('a', null) }, control('b', 'EU')];
        const values = {
            parameters: { region: 'UK' },
            parameterControlValues: { a: 'US' },
        };
        const reset = setDeliveryControlValue(saved, values, 'a', undefined);
        expect(reset).toEqual({
            parameters: { region: 'UK' },
            parameterControlValues: undefined,
        });
        expect(getDeliveryControlValue(saved[0], reset)).toBe('UK');
    });

    it('keeps an entry equal to the saved value when a value by name would win', () => {
        expect(
            setDeliveryControlValue(
                controls,
                {
                    parameters: { region: 'UK' },
                    parameterControlValues: undefined,
                },
                'a',
                'EU',
            ).parameterControlValues,
        ).toEqual({ a: 'EU' });
    });

    it('keeps an entry on a control with several parameters unless every one resolves to it', () => {
        const jk: DashboardParameterControl = {
            ...control('jk', 'EU'),
            parameters: { j: 'all', k: 'all' },
        };
        expect(
            setDeliveryControlValue(
                [jk],
                {
                    parameters: { j: 'UK', k: 'US' },
                    parameterControlValues: undefined,
                },
                'jk',
                'UK',
            ).parameterControlValues,
        ).toEqual({ jk: 'UK' });
    });

    it('editing one control leaves another on the same parameter untouched', () => {
        const a: DashboardParameterControl = {
            ...control('a', 'EU'),
            parameters: { k: { only: ['tile-a'] } },
        };
        const b: DashboardParameterControl = {
            ...control('b', 'EU'),
            parameters: { j: 'all', k: { only: ['tile-b'] } },
        };
        const values = {
            parameters: { k: 'UK', j: 'XX' },
            parameterControlValues: undefined,
        };
        const edited = setDeliveryControlValue([a, b], values, 'a', 'US');
        expect(edited).toEqual({
            parameters: { k: 'UK', j: 'XX' },
            parameterControlValues: { a: 'US' },
        });
        expect(getDeliveryControlValue(b, edited)).toBe(
            getDeliveryControlValue(b, values),
        );
    });
});

describe('getDeliveryParameterSeed', () => {
    it('keeps a pick equal to the saved value when a value by name would win', () => {
        expect(
            getDeliveryParameterSeed({
                controls,
                areControlsSaved: true,
                controlPicks: { a: 'EU' },
                parameters: { region: 'UK' },
                shownValues: {},
            }).parameterControlValues,
        ).toEqual({ a: 'EU' });
    });

    it('skips a saved control the viewer cleared, as a delivery cannot clear a control', () => {
        expect(
            getDeliveryParameterSeed({
                controls,
                areControlsSaved: true,
                controlPicks: { a: null, b: 'US' },
                parameters: {},
                shownValues: {},
            }),
        ).toEqual({
            parameters: undefined,
            parameterControlValues: { b: 'US' },
        });
    });
});
