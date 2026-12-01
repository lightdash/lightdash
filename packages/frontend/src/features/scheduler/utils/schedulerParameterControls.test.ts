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

    it('drops a value by name on an edit, leaving it on the other controls of the parameter', () => {
        const byName = {
            parameters: { region: 'UK', other: 'x' },
            parameterControlValues: undefined,
        };
        expect(getDeliveryControlValue(controls[0], byName)).toBe('UK');
        expect(setDeliveryControlValue(controls, byName, 'a', 'US')).toEqual({
            parameters: { other: 'x' },
            parameterControlValues: { a: 'US', b: 'UK' },
        });
    });

    it('gives no entry to a control that also sets a parameter the value by name did not cover', () => {
        const a: DashboardParameterControl = {
            ...control('a', 'EU'),
            parameters: { k: { only: ['tile-a'] } },
        };
        const b: DashboardParameterControl = {
            ...control('b', 'EU'),
            parameters: { j: 'all', k: { only: ['tile-b'] } },
        };
        expect(
            setDeliveryControlValue(
                [a, b],
                { parameters: { k: 'X' }, parameterControlValues: undefined },
                'a',
                'Y',
            ),
        ).toEqual({
            parameters: undefined,
            parameterControlValues: { a: 'Y' },
        });
    });
});

describe('getDeliveryParameterSeed', () => {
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
