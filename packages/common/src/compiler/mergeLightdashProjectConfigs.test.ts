import {
    DEFAULT_SPOTLIGHT_CONFIG,
    type LightdashProjectConfig,
} from '../types/lightdashProjectConfig';
import { loadLightdashProjectConfig } from '../utils/loadLightdashProjectConfig';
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

    describe('a section that is empty in a config file', () => {
        it('uses default Spotlight settings when the only contributor has an empty Spotlight section', async () => {
            const config = await loadLightdashProjectConfig(
                'spotlight:\nparameters:\n  region:\n    label: Region\n    allow_custom_values: true\n',
            );

            expect(
                mergeLightdashProjectConfigs([
                    { sourceName: 'pulled', config },
                ]),
            ).toEqual({
                config: {
                    spotlight: DEFAULT_SPOTLIGHT_CONFIG,
                    parameters: {
                        region: { label: 'Region', allow_custom_values: true },
                    },
                },
                warnings: [],
            });
        });

        it.each([
            'spotlight',
            'parameters',
            'custom_granularities',
            'defaults',
            'table_groups',
            'content_as_code',
        ])('treats an empty %s section as absent', async (section) => {
            const empty = await loadLightdashProjectConfig(`${section}:\n`);
            const sources = [
                { sourceName: 'empty', config: empty },
                { sourceName: 'jaffle', config: jaffle },
                { sourceName: 'yaml', config: yaml },
            ];
            const absent = [sources[1], sources[2]];

            expect(mergeLightdashProjectConfigs(sources)).toEqual(
                mergeLightdashProjectConfigs(absent),
            );
        });

        it('takes an empty section from a later source as absent too', async () => {
            const withEmptySections = await loadLightdashProjectConfig(
                [
                    'spotlight:',
                    'parameters:',
                    'custom_granularities:',
                    'defaults:',
                    'table_groups:',
                    'content_as_code:',
                    '',
                ].join('\n'),
            );

            expect(
                mergeLightdashProjectConfigs([
                    { sourceName: 'jaffle', config: jaffle },
                    { sourceName: 'empty', config: withEmptySections },
                    { sourceName: 'yaml', config: yaml },
                ]),
            ).toEqual(
                mergeLightdashProjectConfigs([
                    { sourceName: 'jaffle', config: jaffle },
                    { sourceName: 'yaml', config: yaml },
                ]),
            );
        });

        it('treats a config file with only empty sections as no config', async () => {
            const onlyEmptySections = await loadLightdashProjectConfig(
                'spotlight:\nparameters:\n',
            );

            expect(
                mergeLightdashProjectConfigs([
                    { sourceName: 'empty', config: onlyEmptySections },
                    { sourceName: 'yaml', config: yaml },
                ]),
            ).toEqual({ config: yaml, warnings: [] });
        });
    });

    describe('keys named like built-in object properties', () => {
        const builtInNames = ['constructor', 'toString', 'hasOwnProperty'];
        const parametersNamed = (
            names: string[],
            label: string,
        ): LightdashProjectConfig => ({
            spotlight: DEFAULT_SPOTLIGHT_CONFIG,
            parameters: Object.fromEntries(
                names.map((name) => [name, { label }]),
            ),
        });

        it('keeps them', () => {
            const { config, warnings } = mergeLightdashProjectConfigs([
                {
                    sourceName: 'a',
                    config: parametersNamed(builtInNames, 'From a'),
                },
                { sourceName: 'b', config: jaffle },
            ]);

            expect(Object.keys(config.parameters ?? {}).sort()).toEqual(
                [...builtInNames, 'region'].sort(),
            );
            expect(config.parameters?.constructor).toEqual({
                label: 'From a',
            });
            expect(warnings).toEqual([]);
        });

        it('reports a conflict on them with the right source', () => {
            const { config, warnings } = mergeLightdashProjectConfigs([
                {
                    sourceName: 'a',
                    config: parametersNamed(['toString'], 'From a'),
                },
                {
                    sourceName: 'b',
                    config: parametersNamed(['toString'], 'From b'),
                },
            ]);

            expect(config.parameters?.toString).toEqual({ label: 'From a' });
            expect(warnings).toEqual([
                'Project config "parameters.toString" is defined in sources "a" and "b" with different values. The value from "a" is used.',
            ]);
        });

        it('keeps a __proto__ key as a plain key and does not change the prototype', async () => {
            const withProtoKey = await loadLightdashProjectConfig(
                [
                    'parameters:',
                    '  __proto__:',
                    '    label: Proto',
                    '    allow_custom_values: true',
                    'table_groups:',
                    '  __proto__:',
                    '    label: Proto group',
                    '',
                ].join('\n'),
            );

            const { config } = mergeLightdashProjectConfigs([
                { sourceName: 'a', config: withProtoKey },
                { sourceName: 'b', config: jaffle },
            ]);

            expect(Object.keys(config.parameters ?? {}).sort()).toEqual([
                '__proto__',
                'region',
            ]);
            expect(
                Object.getOwnPropertyDescriptor(config.parameters, '__proto__')
                    ?.value,
            ).toEqual({ label: 'Proto', allow_custom_values: true });
            expect(Object.getPrototypeOf(config.parameters)).toBe(
                Object.prototype,
            );
            expect(Object.getPrototypeOf(config.table_groups)).toBe(
                Object.prototype,
            );
            expect(Object.keys(config.table_groups ?? {}).sort()).toEqual([
                '__proto__',
                'finance',
            ]);
        });
    });
});
