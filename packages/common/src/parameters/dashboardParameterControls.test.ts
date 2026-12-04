import { type DashboardParameterControl } from '../types/dashboard';
import {
    applyParameterControlValues,
    fillParameterControls,
    getControlTileUuids,
    getMalformedParameterControlMessages,
    getParameterControlSetter,
    getParameterMirror,
    getStoredParameterControlValues,
    getTileParameterInputs,
    pruneParameterControls,
    validateParameterControls,
} from './dashboardParameterControls';

const control = (
    id: string,
    parameters: DashboardParameterControl['parameters'],
    value: DashboardParameterControl['value'] = null,
): DashboardParameterControl => ({
    id,
    label: id,
    value,
    valueType: { type: 'string', multiple: false },
    parameters,
});

describe('parameter control targeting', () => {
    const controls = [
        control(
            'default',
            { region: { except: ['b', 'c'] }, currency: 'all' },
            'EMEA',
        ),
        control('comparison', { region: { only: ['b'] } }, 'US'),
    ];
    it('resolves each key independently and excludes controlled keys even without discovery', () => {
        expect(getParameterControlSetter(controls, 'region', 'a')?.id).toBe(
            'default',
        );
        expect(getParameterControlSetter(controls, 'region', 'b')?.id).toBe(
            'comparison',
        );
        expect(
            getTileParameterInputs({
                controls,
                tileUuid: 'c',
                tileParameterReferences: {},
                overrides: { region: 'override', other: 'outside' },
            }),
        ).toEqual({
            dashboardValues: { currency: 'EMEA', other: 'outside' },
            excludedKeys: ['region'],
        });
        expect(
            getTileParameterInputs({
                controls,
                tileUuid: 'b',
                tileParameterReferences: {},
                overrides: { region: 'override' },
            }).dashboardValues.region,
        ).toBe('override');
        expect(
            getControlTileUuids({
                control: controls[1],
                controls,
                tileParameterReferences: {},
            }),
        ).toEqual(['b']);
    });
    it('treats a malformed saved range like an empty control', () => {
        const rangeControl = (value: DashboardParameterControl['value']) => ({
            ...control('range', { period: 'all' }, value),
            valueType: { type: 'date_range' as const, multiple: false },
        });
        const inputs = (value: DashboardParameterControl['value']) =>
            getTileParameterInputs({
                controls: [rangeControl(value)],
                tileUuid: 'a',
                tileParameterReferences: { a: ['period'] },
                overrides: {},
            });
        const malformed = {
            operator: 'inThePast',
            values: [0],
            settings: { unitOfTime: 'days', completed: false },
        } as unknown as DashboardParameterControl['value'];
        expect(inputs(malformed)).toEqual(inputs(null));
        expect(inputs(malformed).dashboardValues).toEqual({});
    });
    it('a picked control beats a value by key on its tiles only', () => {
        const resolve = (tileUuid: string) =>
            getTileParameterInputs({
                controls,
                tileUuid,
                tileParameterReferences: {},
                overrides: { region: 'by-key' },
                pickedControlIds: ['comparison'],
            }).dashboardValues.region;
        expect(resolve('b')).toBe('US');
        expect(resolve('a')).toBe('by-key');
    });
    it('validates default and explicit assignments independent of control order', () => {
        expect(validateParameterControls(controls)).toEqual([]);
        expect(
            validateParameterControls(
                [control('chosen', { region: { only: ['a'] } }), controls[0]],
                {},
                () => 'Orders',
            ),
        ).toEqual([
            'Parameter region on tile Orders is set by both default and chosen',
        ]);
        expect(
            validateParameterControls([
                control('a', { region: 'all' }),
                control('b', { region: { except: [] } }),
            ]),
        ).toHaveLength(1);
        expect(
            validateParameterControls([
                control('a', { region: { only: ['x', 'x'] } }),
                control('b', { region: { only: ['x'] } }),
            ]),
        ).toHaveLength(1);
    });
    it('rejects malformed data and duplicate ids without throwing', () => {
        expect(getMalformedParameterControlMessages(null)).toHaveLength(1);
        expect(
            validateParameterControls([
                control('a', { region: { only: ['x'], except: [] } } as never),
            ]),
        ).toHaveLength(1);
        expect(
            validateParameterControls([control('a', {}), control('a', {})]),
        ).toHaveLength(1);
    });
    it('rejects duplicate and malformed stored portable slugs', () => {
        expect(
            validateParameterControls([
                { ...control('a', {}), slug: 'region' },
                { ...control('b', {}), slug: 'region' },
            ]),
        ).toContain('Parameter control slug "region" is duplicated');
        expect(
            getMalformedParameterControlMessages([
                { ...control('a', {}), slug: 'Invalid slug' },
            ]),
        ).toHaveLength(1);
    });
    it('prunes stale tiles, deduplicates lists and canonicalizes empty exceptions', () => {
        expect(
            pruneParameterControls(
                [
                    control('a', {
                        region: { except: ['gone'] },
                        currency: { only: ['a', 'a', 'gone'] },
                    }),
                ],
                { isTile: (id) => id === 'a' },
            )[0].parameters,
        ).toEqual({ region: 'all', currency: { only: ['a'] } });
    });
    it('mirrors the default value first and preserves a null chosen value', () => {
        expect(
            getParameterMirror([
                control(
                    'first',
                    { region: { only: ['a'] }, week: { only: [] } },
                    'US',
                ),
                control('default', { region: 'all' }),
                control('last', { week: { only: ['b'] } }, 'later'),
            ]),
        ).toEqual({ week: { parameterName: 'week', value: 'US' } });
    });
    it('respects shadowed reserved names in fill and resolution', () => {
        const args = {
            dashboardParameters: {},
            definitions: {},
            tileParameterReferences: { a: ['date_zoom', 'region'] },
            parameterOrder: [],
        };
        expect(
            fillParameterControls(args).map((c) => Object.keys(c.parameters)),
        ).toEqual([['region']]);
        expect(
            fillParameterControls({
                ...args,
                userParameterNames: ['date_zoom'],
            }),
        ).toHaveLength(2);
        const reserved = [control('zoom', { date_zoom: 'all' }, 'week')];
        expect(
            getTileParameterInputs({
                controls: reserved,
                tileUuid: 'a',
                tileParameterReferences: {},
                overrides: {},
            }).dashboardValues,
        ).toEqual({});
        expect(
            getTileParameterInputs({
                controls: reserved,
                tileUuid: 'a',
                tileParameterReferences: {},
                overrides: {},
                userParameterNames: ['date_zoom'],
            }).dashboardValues,
        ).toEqual({ date_zoom: 'week' });
    });
});

describe('applyParameterControlValues', () => {
    const controls = [
        control('sales', { region: { except: ['b'] } }, 'EMEA'),
        control('ops', { region: { only: ['b'] } }, 'US'),
    ];

    it('replaces the value of each control with an entry, by id', () => {
        expect(applyParameterControlValues(controls, { ops: 'APAC' })).toEqual([
            controls[0],
            { ...controls[1], value: 'APAC' },
        ]);
    });

    it('ignores an entry for a control that is not in the list', () => {
        expect(applyParameterControlValues(controls, { deleted: 'X' })).toEqual(
            controls,
        );
    });

    it('clears a control with a null entry', () => {
        expect(
            applyParameterControlValues(controls, { sales: null })[0].value,
        ).toBeNull();
    });
});

describe('getStoredParameterControlValues', () => {
    it('keeps only the entries that hold a value', () => {
        expect(
            getStoredParameterControlValues({
                a: 'EU',
                b: null,
                c: '',
                d: [],
                e: 0,
                f: ['x'],
            }),
        ).toEqual({ a: 'EU', e: 0, f: ['x'] });
    });

    it('is undefined when nothing is left or the input is not a map', () => {
        expect(getStoredParameterControlValues({ b: null })).toBeUndefined();
        expect(getStoredParameterControlValues(undefined)).toBeUndefined();
        expect(getStoredParameterControlValues(['EU'])).toBeUndefined();
        expect(getStoredParameterControlValues('EU')).toBeUndefined();
    });
});

describe('date range parameter controls', () => {
    const range = {
        operator: 'inThePast',
        values: [14],
        settings: { unitOfTime: 'days', completed: false },
    } as DashboardParameterControl['value'];
    const rangeControl: DashboardParameterControl = {
        ...control('period', { period: 'all' }, range),
        valueType: { type: 'date_range', multiple: false },
    };

    it('accepts a range value and valueType', () => {
        expect(getMalformedParameterControlMessages([rangeControl])).toEqual(
            [],
        );
        expect(getParameterMirror([rangeControl])).toEqual({
            period: { parameterName: 'period', value: range },
        });
    });

    it('stores a range delivery value', () => {
        expect(getStoredParameterControlValues({ period: range })).toEqual({
            period: range,
        });
    });
});
