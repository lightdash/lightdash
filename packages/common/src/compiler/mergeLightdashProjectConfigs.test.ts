import {
    DEFAULT_SPOTLIGHT_CONFIG,
    type LightdashProjectConfig,
} from '../types/lightdashProjectConfig';
import { mergeLightdashProjectConfigs } from './mergeLightdashProjectConfigs';

const none: LightdashProjectConfig = { spotlight: DEFAULT_SPOTLIGHT_CONFIG };
const jaffle: LightdashProjectConfig = {
    spotlight: {
        default_visibility: 'hide',
        categories: { sales: { label: 'Sales', color: 'green' } },
    },
    parameters: { region: { label: 'Region', default: 'emea' } },
    defaults: { case_sensitive: false },
    table_groups: { finance: { label: 'Finance' } },
};
const yaml: LightdashProjectConfig = {
    spotlight: {
        default_visibility: 'show',
        categories: {
            sales: { label: 'Sales & Orders', color: 'blue' },
            customers: { label: 'Customer Analytics', color: 'green' },
        },
    },
    parameters: { status: { label: 'Status' } },
    defaults: { case_sensitive: true, column_totals: false },
    custom_granularities: {
        fiscal_week: {
            label: 'Fiscal week',
            sql: 'date_trunc(week, ${COLUMN})',
        },
    },
};

describe('mergeLightdashProjectConfigs', () => {
    it('returns the default config when no source has a config file', () => {
        expect(
            mergeLightdashProjectConfigs([
                { sourceName: 'a', config: none },
                { sourceName: 'b', config: none },
            ]),
        ).toEqual({ config: none, warnings: [] });
    });

    it('returns the only config unchanged, whichever source has it', () => {
        expect(
            mergeLightdashProjectConfigs([
                { sourceName: 'a', config: none },
                { sourceName: 'b', config: yaml },
            ]),
        ).toEqual({ config: yaml, warnings: [] });
    });

    it('unions each section, keeps the earliest value on a conflict and reports it', () => {
        const { config, warnings } = mergeLightdashProjectConfigs([
            { sourceName: 'jaffle', config: jaffle },
            { sourceName: 'yaml', config: yaml },
        ]);

        expect(config).toEqual({
            spotlight: {
                default_visibility: 'hide',
                categories: {
                    sales: { label: 'Sales', color: 'green' },
                    customers: { label: 'Customer Analytics', color: 'green' },
                },
            },
            parameters: {
                region: { label: 'Region', default: 'emea' },
                status: { label: 'Status' },
            },
            defaults: { case_sensitive: false, column_totals: false },
            custom_granularities: yaml.custom_granularities,
            table_groups: jaffle.table_groups,
        });
        expect(warnings).toEqual([
            'Project config "spotlight.categories.sales" is defined in sources "jaffle" and "yaml" with different values. The value from "jaffle" is used.',
            'Project config "defaults.case_sensitive" is defined in sources "jaffle" and "yaml" with different values. The value from "jaffle" is used.',
        ]);
    });

    it('does not report a key that two sources define the same way', () => {
        expect(
            mergeLightdashProjectConfigs([
                { sourceName: 'a', config: jaffle },
                { sourceName: 'b', config: structuredClone(jaffle) },
            ]).warnings,
        ).toEqual([]);
    });
});
