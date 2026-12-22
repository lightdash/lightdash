import {
    ChartKind,
    CustomFormatType,
    type VizTableConfig,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { setChartConfig } from './actions/commonChartActions';
import { tableVisSlice, updateColumnFormatOption } from './tableVisSlice';

const { reducer } = tableVisSlice;

const config: VizTableConfig = {
    type: ChartKind.TABLE,
    metadata: { version: 1 },
    display: {},
    columns: {
        revenue: {
            reference: 'revenue',
            label: 'Revenue',
            visible: true,
            frozen: false,
        },
    },
};

const loadedState = () => reducer(undefined, setChartConfig(config));

describe('tableVisSlice column format options', () => {
    it('sets a format option on a column', () => {
        const state = reducer(
            loadedState(),
            updateColumnFormatOption({
                reference: 'revenue',
                path: 'type',
                value: CustomFormatType.CURRENCY,
            }),
        );

        expect(state.columns?.revenue.formatOptions).toEqual({
            type: CustomFormatType.CURRENCY,
        });
    });

    it('merges later options into the existing format', () => {
        const withType = reducer(
            loadedState(),
            updateColumnFormatOption({
                reference: 'revenue',
                path: 'type',
                value: CustomFormatType.PERCENT,
            }),
        );
        const state = reducer(
            withType,
            updateColumnFormatOption({
                reference: 'revenue',
                path: 'round',
                value: 1,
            }),
        );

        expect(state.columns?.revenue.formatOptions).toEqual({
            type: CustomFormatType.PERCENT,
            round: 1,
        });
    });

    it('removes format options when the type goes back to default', () => {
        const withType = reducer(
            loadedState(),
            updateColumnFormatOption({
                reference: 'revenue',
                path: 'type',
                value: CustomFormatType.PERCENT,
            }),
        );
        const state = reducer(
            withType,
            updateColumnFormatOption({
                reference: 'revenue',
                path: 'type',
                value: CustomFormatType.DEFAULT,
            }),
        );

        expect(state.columns?.revenue).not.toHaveProperty('formatOptions');
    });

    it('ignores columns that are not in the config', () => {
        const state = reducer(
            loadedState(),
            updateColumnFormatOption({
                reference: 'missing',
                path: 'type',
                value: CustomFormatType.PERCENT,
            }),
        );

        expect(state.columns).toEqual(config.columns);
    });
});
