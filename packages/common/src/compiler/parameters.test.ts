import { ExploreType, type Explore } from '../types/explore';
import { FilterOperator } from '../types/filter';
import { type LightdashProjectParameter } from '../types/lightdashProjectConfig';
import {
    getAvailableParameterNames,
    getExploreParameterDefinitions,
    getExploreParameterReferences,
    getMissingRequiredParameters,
    getParameterReferences,
    getReferencedParameterDefinitions,
    hasReservedParameterReference,
    validateParameterConfiguration,
    validateParameterNames,
    validateParameterReferences,
} from './parameters';

describe('getParameterReferences', () => {
    it('reads a range end compared in a format expression', () => {
        expect(
            getParameterReferences(
                '${ld.parameters.orders.period.start=="2026-01-01"?"$":"€"}0,0',
            ),
        ).toEqual(['orders.period.start']);
    });

    describe('Project-level parameters', () => {
        it('should extract project parameter with lightdash.parameters format', () => {
            const sql =
                'SELECT * FROM users WHERE status = ${lightdash.parameters.status}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['status']);
        });

        it('should extract project parameter with ld.parameters format', () => {
            const sql =
                'SELECT * FROM orders WHERE region = ${ld.parameters.region}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['region']);
        });

        it('should extract multiple different project parameters', () => {
            const sql =
                'SELECT * FROM orders WHERE region = ${ld.parameters.region} AND status = ${lightdash.parameters.status} AND created_at > ${ld.parameters.date}';
            const result = getParameterReferences(sql);
            expect(result).toContain('region');
            expect(result).toContain('status');
            expect(result).toContain('date');
            expect(result.length).toBe(3);
        });

        it('should return unique parameter names when duplicates exist', () => {
            const sql =
                'SELECT * FROM users WHERE status = ${lightdash.parameters.status} AND created_by = ${lightdash.parameters.status}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['status']);
        });
    });

    describe('Model-level parameters', () => {
        it('should extract model parameter with lightdash.parameters format', () => {
            const sql =
                'SELECT * FROM users WHERE name = ${lightdash.parameters.customers.customer_name}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['customers.customer_name']);
        });

        it('should extract model parameter with ld.parameters format', () => {
            const sql =
                'SELECT * FROM orders WHERE status = ${ld.parameters.orders.status}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['orders.status']);
        });

        it('should extract multiple model parameters', () => {
            const sql =
                'SELECT * FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.name = ${ld.parameters.customers.customer_name} AND o.status = ${lightdash.parameters.orders.status}';
            const result = getParameterReferences(sql);
            expect(result).toContain('customers.customer_name');
            expect(result).toContain('orders.status');
            expect(result.length).toBe(2);
        });

        it('should return unique model parameter names when duplicates exist', () => {
            const sql =
                'SELECT * FROM users WHERE name = ${lightdash.parameters.customers.customer_name} AND created_by = ${ld.parameters.customers.customer_name}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['customers.customer_name']);
        });
    });

    describe('Mixed project and model parameters', () => {
        it('should handle project and model parameters in same SQL', () => {
            const sql =
                'SELECT * FROM users WHERE region = ${ld.parameters.region} AND name = ${ld.parameters.customers.customer_name}';
            const result = getParameterReferences(sql);
            expect(result).toContain('region');
            expect(result).toContain('customers.customer_name');
            expect(result.length).toBe(2);
        });

        it('should extract parameters in CASE statements', () => {
            const sql =
                'SELECT CASE WHEN status = ${ld.parameters.orders.active_status} THEN 1 ELSE 0 END FROM orders WHERE region = ${ld.parameters.region}';
            const result = getParameterReferences(sql);
            expect(result).toContain('orders.active_status');
            expect(result).toContain('region');
            expect(result.length).toBe(2);
        });

        it('should extract parameters in JOIN conditions', () => {
            const sql =
                'SELECT * FROM orders o JOIN customers c ON c.id = o.customer_id AND c.region = ${lightdash.parameters.customers.target_region} AND o.status = ${ld.parameters.active_status}';
            const result = getParameterReferences(sql);
            expect(result).toContain('customers.target_region');
            expect(result).toContain('active_status');
            expect(result.length).toBe(2);
        });
    });

    describe('Conditional format references', () => {
        it.each([
            ['${ld.parameters.currency=="USD"?"$":"€"}0.00', 'currency'],
            ['${lightdash.parameters.currency!="USD"?"€":"$"}0.00', 'currency'],
            [
                '${ld.parameters.orders.currency=="USD"?"$":"€"}0.00',
                'orders.currency',
            ],
            [
                '${lightdash.parameters.orders.currency?"$":"€"}0.00',
                'orders.currency',
            ],
        ])('extracts parameters from %s', (format, parameter) => {
            expect(getParameterReferences('SUM(amount)', format)).toEqual([
                parameter,
            ]);
        });

        it('deduplicates references across SQL and conditional formats', () => {
            expect(
                getParameterReferences(
                    '${ld.parameters.currency}',
                    '${ld.parameters.currency==lightdash.parameters.preferred?"$":"€"}0.00',
                ),
            ).toEqual(['currency', 'preferred']);
        });

        it('does not scan bare references outside a conditional placeholder', () => {
            expect(
                getParameterReferences(
                    '${ld.parameters.currency=="USD"?"$":"€"} ld.parameters.fake',
                ),
            ).toEqual(['currency']);
        });

        it.each([
            '${ld.parameters.currency=="USD"?"ld.parameters.caption":"lightdash.parameters.fallback"}',
            "${ld.parameters.currency=='ld.parameters.caption'?'$':'€'}",
            '${"lightdash.parameters.caption"==ld.parameters.currency?"$":"€"}',
            '${ld.parameters.currency=="Why? ld.parameters.caption: \\"USD\\""?"$":"€"}',
            '${ld.parameters.currency?ld.parameters.caption:lightdash.parameters.fallback}',
        ])('ignores literal text and output branches in %s', (format) => {
            expect(getParameterReferences(format)).toEqual(['currency']);
        });

        it.each([
            '${ld.parameters.currency=="USD?: ld.parameters.caption"}',
            '${ld.parameters.orders.currency.extra=="USD"?"$":"€"}',
            '${ld.parameters.currency-invalid=="USD"?"$":"€"}',
        ])(
            'does not extract references from unsupported expressions: %s',
            (format) => {
                expect(getParameterReferences(format)).toEqual([]);
            },
        );
    });

    describe('Liquid template references', () => {
        it('should extract parameters from {% if %} liquid tags', () => {
            const sql =
                '{% if ld.parameters.source_schema == "jaffle" %}jaffle.orders{% else %}public.orders{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['source_schema']);
        });

        it('should extract parameters from {% elsif %} branches', () => {
            const sql =
                '{% if ld.parameters.grain == "day" %}d' +
                '{% elsif ld.parameters.fallback == "week" %}w' +
                '{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toContain('grain');
            expect(result).toContain('fallback');
            expect(result.length).toBe(2);
        });

        it('should extract parameters from {% case %} / {% when %} blocks', () => {
            const sql =
                '{% case ld.parameters.region %}{% when "EU" %}eu{% when "US" %}us{% endcase %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['region']);
        });

        it('should extract parameters from {% assign %} tags', () => {
            const sql = '{% assign foo = ld.parameters.bar %}SELECT {{ foo }}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['bar']);
        });

        it('should extract parameters used with liquid operators (contains)', () => {
            const sql =
                '{% if ld.parameters.tags contains "premium" %}premium{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['tags']);
        });

        it('should extract parameters from lightdash.parameters in liquid tags', () => {
            const sql =
                '{% if lightdash.parameters.grain == "day" %}day{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['grain']);
        });

        it('should extract model-scoped parameters from liquid tags', () => {
            const sql =
                '{% if ld.parameters.orders.status == "active" %}active{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['orders.status']);
        });

        it('should NOT detect ld.query.fields as a parameter', () => {
            const sql =
                '{% if ld.query.fields contains "orders.id" %}has_id{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should extract both ${} and liquid-bare references in the same string', () => {
            const sql =
                '{% if ld.parameters.region == "EU" %}SELECT * FROM eu_orders{% else %}SELECT * FROM ${ld.parameters.fallback_table}{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toContain('region');
            expect(result).toContain('fallback_table');
            expect(result.length).toBe(2);
        });

        it('should accept multiple sources and dedupe', () => {
            const sql = '${ld.parameters.x}';
            const format = '${ld.parameters.x}${ld.parameters.y}';
            const result = getParameterReferences(sql, format);
            expect(result).toContain('x');
            expect(result).toContain('y');
            expect(result.length).toBe(2);
        });

        it('should ignore undefined sources', () => {
            const result = getParameterReferences(
                '${ld.parameters.x}',
                undefined,
            );
            expect(result).toEqual(['x']);
        });
    });

    describe('Negative cases — false-positive guards', () => {
        it('should not match bare ld.parameters.X when no liquid tags are present', () => {
            // Without {%, the broad scan never fires — only ${...} is matched.
            const sql =
                'SELECT * FROM tbl -- ld.parameters.fake_ref in a comment';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should not match suffixed identifiers like myld.parameters.x in liquid SQL', () => {
            // Left boundary in the broad regex prevents matching after a word/dot char.
            const sql =
                '{% if ld.parameters.real == 1 %}SELECT myld.parameters.fake{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['real']);
        });

        it('should not match if the left boundary is another dot (e.g. table.ld.parameters.x)', () => {
            const sql =
                '{% if ld.parameters.real == 1 %}SELECT t.ld.parameters.fake{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['real']);
        });

        it('limitation: a quoted SQL identifier "ld.parameters.fake" inside liquid SQL IS still matched', () => {
            // Documented behavior: column names with literal `ld.parameters.X` are
            // exceedingly rare (warehouses require quoting for dots in identifiers)
            // and a false-positive in detection is harmless (UI shows extra param).
            const sql =
                'SELECT "ld.parameters.fake" FROM t WHERE {% if ld.parameters.real %}1{% endif %}';
            const result = getParameterReferences(sql);
            expect(result).toContain('real');
            expect(result).toContain('fake');
        });
    });

    describe('Edge cases and validation', () => {
        it('should return empty array when no parameter references exist', () => {
            const sql = 'SELECT * FROM users WHERE status = "active"';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should handle empty parameter names gracefully', () => {
            const sql = 'SELECT * FROM users WHERE status = ${ld.parameters.}';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should handle malformed parameter syntax', () => {
            const sql = 'SELECT * FROM users WHERE status = ${ld.parameters';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should reject parameters with invalid characters', () => {
            const sql =
                'SELECT * FROM users WHERE status = ${ld.parameters.users.status-invalid}';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should reject parameters with too many dots', () => {
            const sql =
                'SELECT * FROM users WHERE status = ${ld.parameters.users.status.extra}';
            const result = getParameterReferences(sql);
            expect(result).toEqual([]);
        });

        it('should filter out invalid parameters but keep valid ones', () => {
            const sql =
                'SELECT * FROM users WHERE valid = ${ld.parameters.users.status} AND invalid = ${ld.parameters.users.status.extra}';
            const result = getParameterReferences(sql);
            expect(result).toEqual(['users.status']);
        });
    });

    describe('Performance scenarios', () => {
        it('should handle large SQL strings efficiently', () => {
            const baseSQL = 'SELECT * FROM users WHERE ';
            const conditions = Array.from(
                { length: 50 },
                (_, i) => `field${i} = \${ld.parameters.table${i}.param${i}}`,
            ).join(' AND ');
            const sql = baseSQL + conditions;

            const result = getParameterReferences(sql);
            expect(result.length).toBe(50);
            expect(result[0]).toBe('table0.param0');
            expect(result[49]).toBe('table49.param49');
        });

        it('should handle SQL with many duplicate parameter references', () => {
            const conditions = Array.from(
                { length: 20 },
                () => 'status = ${ld.parameters.users.status}',
            ).join(' OR ');
            const sql = `SELECT * FROM users WHERE ${conditions}`;

            const result = getParameterReferences(sql);
            expect(result).toEqual(['users.status']);
        });
    });

    describe('Parameter scoping and name conflicts', () => {
        it('should distinguish between project and model parameters with same name', () => {
            const sql =
                'SELECT * FROM users WHERE region = ${ld.parameters.region} AND user_region = ${ld.parameters.users.region}';
            const result = getParameterReferences(sql);
            expect(result).toContain('region'); // project-level
            expect(result).toContain('users.region'); // model-level
            expect(result.length).toBe(2);
        });

        it('should handle multiple same-named parameters across different scopes', () => {
            const sql =
                'SELECT * FROM orders o JOIN customers c ON c.id = o.customer_id WHERE ' +
                'o.status = ${ld.parameters.status} AND ' + // project-level status
                'o.order_status = ${ld.parameters.orders.status} AND ' + // model-level orders.status
                'c.customer_status = ${lightdash.parameters.customers.status}'; // model-level customers.status
            const result = getParameterReferences(sql);
            expect(result).toContain('status'); // project-level
            expect(result).toContain('orders.status'); // model-level
            expect(result).toContain('customers.status'); // model-level
            expect(result.length).toBe(3);
        });

        it('should correctly scope parameters in complex JOIN conditions', () => {
            const sql =
                'SELECT * FROM orders o ' +
                'LEFT JOIN customers c ON c.id = o.customer_id AND c.region = ${ld.parameters.region} ' + // project-level
                'LEFT JOIN products p ON p.id = o.product_id AND p.category = ${ld.parameters.products.category} ' + // model-level
                'WHERE o.region = ${lightdash.parameters.orders.region}'; // model-level with same name as project
            const result = getParameterReferences(sql);
            expect(result).toContain('region'); // project-level
            expect(result).toContain('products.category'); // model-level
            expect(result).toContain('orders.region'); // model-level with same name
            expect(result.length).toBe(3);
        });

        it('should handle same parameter name across multiple model scopes', () => {
            const sql =
                'SELECT * FROM orders o JOIN customers c ON c.id = o.customer_id WHERE ' +
                'o.created_date >= ${ld.parameters.orders.start_date} AND ' +
                'c.created_date >= ${lightdash.parameters.customers.start_date}';
            const result = getParameterReferences(sql);
            expect(result).toContain('orders.start_date');
            expect(result).toContain('customers.start_date');
            expect(result.length).toBe(2);
        });
    });
});

describe('validateParameterNames', () => {
    it('should accept valid parameter names (alphanumeric, underscores, hyphens)', () => {
        const result = validateParameterNames({
            status: { label: 'Status', default: 'active' },
            region123: { label: 'Region', default: 'US' },
            USER_ID: { label: 'User ID', default: '1' },
            user_name: { label: 'User Name', default: 'John' },
            _private: { label: 'Private', default: 'value' },
            'user-id': { label: 'User ID', default: '123' },
            'region-code': { label: 'Region Code', default: 'US' },
        });
        expect(result.isInvalid).toBe(false);
        expect(result.invalidParameters).toEqual([]);
    });

    it('should reject invalid parameter names (dots, spaces, special chars)', () => {
        const result = validateParameterNames({
            'user.name': { label: 'User Name', default: 'John' },
            'user name': { label: 'User Name', default: 'John' },
            'user@email': { label: 'User Email', default: 'test' },
            price$amount: { label: 'Price Amount', default: '100' },
            'value#hash': { label: 'Value Hash', default: 'abc' },
            '': { label: 'Empty', default: 'value' },
        });
        expect(result.isInvalid).toBe(true);
        expect(result.invalidParameters).toContain('user.name');
        expect(result.invalidParameters).toContain('user name');
        expect(result.invalidParameters).toContain('user@email');
        expect(result.invalidParameters).toContain('price$amount');
        expect(result.invalidParameters).toContain('value#hash');
        expect(result.invalidParameters).toContain('');
    });

    it('should handle edge cases (undefined, empty)', () => {
        expect(validateParameterNames(undefined).isInvalid).toBe(false);
        expect(validateParameterNames(undefined).invalidParameters).toEqual([]);
        expect(validateParameterNames({}).isInvalid).toBe(false);
        expect(validateParameterNames({}).invalidParameters).toEqual([]);
    });

    it('should identify mixed valid and invalid parameters', () => {
        const result = validateParameterNames({
            validParam1: { label: 'Valid Param 1', default: 'value1' },
            'invalid.param': { label: 'Invalid Param', default: 'value2' },
            valid_param2: { label: 'Valid Param 2', default: 'value3' },
            'another invalid': { label: 'Another Invalid', default: 'value4' },
            'valid-param3': { label: 'Valid Param 3', default: 'value5' },
        });
        expect(result.isInvalid).toBe(true);
        expect(result.invalidParameters).toHaveLength(2);
        expect(result.invalidParameters).toContain('invalid.param');
        expect(result.invalidParameters).toContain('another invalid');
    });

    it('should not fail on reserved parameter names (user param wins, surfaced separately)', () => {
        const result = validateParameterNames({
            date_zoom: { label: 'Date zoom', default: 'week' },
        });
        expect(result.isInvalid).toBe(false);
        expect(result.reservedParameters).toContain('date_zoom');
        expect(result.invalidParameters).toEqual([]);
    });

    it('should report invalid and reserved names separately (only invalid fails)', () => {
        const result = validateParameterNames({
            'bad.name': { label: 'Bad', default: 'x' },
            date_zoom: { label: 'Date zoom', default: 'week' },
            good_name: { label: 'Good', default: 'y' },
        });
        expect(result.isInvalid).toBe(true);
        expect(result.invalidParameters).toEqual(['bad.name']);
        expect(result.reservedParameters).toEqual(['date_zoom']);
    });
});

describe('hasReservedParameterReference', () => {
    it('returns true when a reserved parameter is referenced', () => {
        expect(hasReservedParameterReference(['region', 'date_zoom'])).toBe(
            true,
        );
    });

    it('returns false when only user parameters are referenced', () => {
        expect(hasReservedParameterReference(['region', 'status'])).toBe(false);
    });

    it('returns false for an empty list', () => {
        expect(hasReservedParameterReference([])).toBe(false);
    });
});

describe('getMissingRequiredParameters', () => {
    it('flags a referenced parameter with no value and no default', () => {
        const result = getMissingRequiredParameters(
            ['region'],
            {},
            { region: { label: 'Region' } },
        );
        expect(result).toEqual(['region']);
    });

    it('flags a range whose default is unreadable', () => {
        expect(
            getMissingRequiredParameters(
                ['period.start'],
                {},
                {
                    period: {
                        label: 'Period',
                        type: 'date_range',
                        default: 'inThePast 101 years',
                    },
                },
            ),
        ).toEqual(['period']);
        expect(
            getMissingRequiredParameters(
                ['period.start'],
                {},
                {
                    period: {
                        label: 'Period',
                        type: 'date_range',
                        default: 'inThePast 7 days',
                    },
                },
            ),
        ).toEqual([]);
    });

    it('does not flag a parameter that has a value', () => {
        const result = getMissingRequiredParameters(
            ['region'],
            { region: 'EU' },
            { region: { label: 'Region' } },
        );
        expect(result).toEqual([]);
    });

    it('does not flag a parameter explicitly set to a falsy value', () => {
        // Key presence, not truthiness: a user can deliberately pick 0, '' or [].
        const result = getMissingRequiredParameters(
            ['amount', 'label', 'tags'],
            { amount: 0, label: '', tags: [] },
            {
                amount: { label: 'Amount' },
                label: { label: 'Label' },
                tags: { label: 'Tags' },
            },
        );
        expect(result).toEqual([]);
    });

    it('does not flag a parameter that has a default', () => {
        const result = getMissingRequiredParameters(
            ['region'],
            {},
            { region: { label: 'Region', default: 'EU' } },
        );
        expect(result).toEqual([]);
    });

    it('does not flag a parameter whose default is a falsy value (0 / empty string)', () => {
        // A declared default counts as supplied (backend uses `default !== undefined`).
        const result = getMissingRequiredParameters(
            ['count', 'note'],
            {},
            {
                count: { label: 'Count', type: 'number', default: 0 },
                note: { label: 'Note', default: '' },
            },
        );
        expect(result).toEqual([]);
    });

    it('still flags a parameter declared with no default key', () => {
        const result = getMissingRequiredParameters(
            ['region'],
            {},
            { region: { label: 'Region' } },
        );
        expect(result).toEqual(['region']);
    });

    it('never flags a reserved parameter as missing', () => {
        // Reserved parameters are resolved server-side, so never user-required.
        const result = getMissingRequiredParameters(['date_zoom'], {}, {});
        expect(result).toEqual([]);
    });
});

describe('validateParameterConfiguration', () => {
    it('should pass for undefined parameters', () => {
        const result = validateParameterConfiguration(undefined);
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });

    it('should pass for empty parameters object', () => {
        const result = validateParameterConfiguration({});
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });

    it('should fail for a date_range parameter with options', () => {
        const result = validateParameterConfiguration({
            period: {
                label: 'Period',
                type: 'date_range',
                options: ['inThePast 14 days'],
            },
        });
        expect(result.isValid).toBe(false);
        expect(result.error).toContain('date_range parameters take no options');
    });

    it('should pass for parameter with options', () => {
        const result = validateParameterConfiguration({
            status: {
                label: 'Status',
                default: 'active',
                options: ['active', 'inactive'],
            },
        });
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });

    it('should pass for parameter with allow_custom_values: true', () => {
        const result = validateParameterConfiguration({
            region: {
                label: 'Region',
                default: 'US',
                allow_custom_values: true,
            },
        });
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });

    it('should pass for parameter with options_from_dimension', () => {
        const result = validateParameterConfiguration({
            customer: {
                label: 'Customer',
                default: 'Acme',
                options_from_dimension: {
                    model: 'customers',
                    dimension: 'name',
                },
            },
        });
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });

    it('should fail for parameter missing options, options_from_dimension, and allow_custom_values', () => {
        const result = validateParameterConfiguration({
            top_n: {
                label: 'Top N',
                description: 'Limit results to the top N records',
                default: 10,
                type: 'number',
            },
        });
        expect(result.isValid).toBe(false);
        expect(result.error).not.toBeNull();
    });

    it('should fail for parameter with allow_custom_values: false and no options', () => {
        const result = validateParameterConfiguration({
            region: {
                label: 'Region',
                default: 'US',
                allow_custom_values: false,
            },
        });
        expect(result.isValid).toBe(false);
        expect(result.error).not.toBeNull();
    });

    it('should pass when mixing valid parameter configurations', () => {
        const result = validateParameterConfiguration({
            status: {
                label: 'Status',
                options: ['active', 'inactive'],
                default: 'active',
            },
            region: {
                label: 'Region',
                allow_custom_values: true,
                default: 'US',
            },
            customer: {
                label: 'Customer',
                options_from_dimension: {
                    model: 'customers',
                    dimension: 'name',
                },
            },
        });
        expect(result.isValid).toBe(true);
        expect(result.error).toBeNull();
    });
});

describe('getExploreParameterDefinitions', () => {
    it('includes active explore parameter aliases so shadowed reserved names can be matched by reference', () => {
        const definitions = getExploreParameterDefinitions({
            name: 'orders',
            label: 'Orders',
            baseTable: 'orders',
            joinedTables: [],
            type: ExploreType.DEFAULT,
            tables: {
                orders: {
                    name: 'orders',
                    label: 'Orders',
                    parameters: {
                        date_zoom: {
                            label: 'Table-scoped date zoom',
                            options: ['week'],
                        },
                    },
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
            },
            parameters: {
                date_zoom: {
                    label: 'Shadowed date zoom',
                    options: ['week'],
                },
            },
        } as unknown as Explore);

        expect(definitions['orders.date_zoom']?.label).toBe(
            'Table-scoped date zoom',
        );
        expect(definitions.date_zoom?.label).toBe('Shadowed date zoom');
    });
});

describe('getReferencedParameterDefinitions', () => {
    const region: LightdashProjectParameter = { label: 'Region' };
    const shadowedDateZoom: LightdashProjectParameter = {
        label: 'Shadowed date zoom',
    };

    it('returns only definitions that are referenced', () => {
        expect(
            getReferencedParameterDefinitions({ region }, ['region']),
        ).toEqual({ region });
    });

    it('excludes references that have no user definition (e.g. a reserved-only reference)', () => {
        // date_zoom is referenced but not user-defined: it is reserved-only and must not show.
        expect(
            getReferencedParameterDefinitions({ region }, ['date_zoom']),
        ).toEqual({});
    });

    it('includes a user-defined parameter that shadows a reserved name', () => {
        expect(
            getReferencedParameterDefinitions({ date_zoom: shadowedDateZoom }, [
                'date_zoom',
            ]),
        ).toEqual({ date_zoom: shadowedDateZoom });
    });

    it('returns nothing when there are no references', () => {
        expect(
            getReferencedParameterDefinitions({ region }, undefined),
        ).toEqual({});
        expect(getReferencedParameterDefinitions({ region }, [])).toEqual({});
    });
});

describe('getExploreParameterReferences', () => {
    it('collects deduplicated references from joins, tables, and fields', () => {
        const references = getExploreParameterReferences({
            name: 'orders',
            label: 'Orders',
            baseTable: 'orders',
            joinedTables: [
                { table: 'customers', parameterReferences: ['region'] },
            ],
            tables: {
                orders: {
                    name: 'orders',
                    label: 'Orders',
                    parameterReferences: ['env'],
                    dimensions: {
                        selected_metric: {
                            name: 'selected_metric',
                            parameterReferences: ['orders.metric', 'region'],
                        },
                    },
                    metrics: {
                        total: {
                            name: 'total',
                            parameterReferences: ['orders.metric'],
                        },
                    },
                    lineageGraph: {},
                },
                customers: {
                    name: 'customers',
                    label: 'Customers',
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
            },
        } as unknown as Explore);

        expect(references.sort()).toEqual(['env', 'orders.metric', 'region']);
    });

    it('returns empty for an explore with no references', () => {
        const references = getExploreParameterReferences({
            name: 'orders',
            label: 'Orders',
            baseTable: 'orders',
            joinedTables: [],
            tables: {
                orders: {
                    name: 'orders',
                    label: 'Orders',
                    dimensions: {},
                    metrics: {},
                    lineageGraph: {},
                },
            },
        } as unknown as Explore);

        expect(references).toEqual([]);
    });
});

describe('date_range parameter references', () => {
    const projectParameters: Record<string, LightdashProjectParameter> = {
        period: {
            label: 'Period',
            type: 'date_range',
            default: 'inThePast 14 days',
        },
        country: { label: 'Country' },
    };
    const available = getAvailableParameterNames(projectParameters, {
        'orders.status': { label: 'Status' },
    });

    it('exposes a date_range parameter only through .start and .end', () => {
        expect(available).toEqual(
            expect.arrayContaining([
                'period.start',
                'period.end',
                'country',
                'orders.status',
            ]),
        );
        expect(available).not.toContain('period');
        expect(() =>
            validateParameterReferences(
                'orders',
                ['period.start', 'period.end', 'country'],
                available,
            ),
        ).not.toThrow();
    });

    it('rejects a bare reference to a date_range parameter', () => {
        expect(() =>
            validateParameterReferences('orders', ['period'], available),
        ).toThrow(
            'Missing parameters: period. Hint: "period" can\'t be used on its own — use ${lightdash.parameters.period.start} or ${lightdash.parameters.period.end}',
        );
    });

    it('keeps the plain message for a model name used as a parameter', () => {
        expect(() =>
            validateParameterReferences('orders', ['orders'], available),
        ).toThrow(
            /^Failed to compile explore "orders"\. Missing parameters: orders\.$/,
        );
    });

    it('rejects .start or .end on a parameter that is not a date_range', () => {
        expect(() =>
            validateParameterReferences('orders', ['country.end'], available),
        ).toThrow(
            'Missing parameters: country.end. Hint: "country" has no .end: only date_range parameters have .start and .end',
        );
    });

    it('rejects a date_range end that clashes with a model parameter', () => {
        expect(() =>
            getAvailableParameterNames(projectParameters, {
                'period.start': { label: 'Start' },
            }),
        ).toThrow(
            'Parameter references "period.start" are ambiguous: they name both a date_range parameter\'s end and a model parameter. Rename one of them.',
        );
    });
});

describe('date_range references resolve to their parameter', () => {
    const definitions: Record<string, LightdashProjectParameter> = {
        period: { label: 'Period', type: 'date_range' },
        region: { label: 'Region' },
    };

    it('reports a range missing once, by its name', () => {
        expect(
            getMissingRequiredParameters(
                ['period.start', 'period.end', 'region'],
                {},
                definitions,
            ),
        ).toEqual(['period', 'region']);
        expect(
            getMissingRequiredParameters(
                ['period.start', 'period.end'],
                {
                    period: {
                        operator: FilterOperator.IN_BETWEEN,
                        values: ['2026-01-01', '2026-01-31'],
                        settings: null,
                    },
                },
                definitions,
            ),
        ).toEqual([]);
    });

    it('keeps a range definition its .start/.end reference', () => {
        expect(
            getReferencedParameterDefinitions(definitions, ['period.end']),
        ).toEqual({ period: definitions.period });
    });
});

// Reference forms that parse today, checked against main; must not change
const EXISTING_REFERENCE_FORMS: [string, string[]][] = [
    ['${lightdash.parameters.region}', ['region']],
    ['${ld.parameters.region}', ['region']],
    ['${ld.parameters.orders.status}', ['orders.status']],
    ['${lightdash.parameters.period.start}', ['period.start']],
    ['${ld.parameters.orders.grain.size}', []],
    ['${ld.parameters.a.b.c}', []],
    ['${ld.parameters.region }', []],
    ['myld.parameters.region', []],
    ['{% if ld.parameters.grain == "day" %}x{% endif %}', ['grain']],
    [
        '{% if ld.parameters.orders.grain == "day" %}x{% endif %}',
        ['orders.grain'],
    ],
    [
        '{% if ld.parameters.orders.statuses.size > 0 %}x{% endif %}',
        ['orders.statuses'],
    ],
    ['{% if ld.parameters.grain.size > 0 %}x{% endif %}', ['grain.size']],
    ['{% if ld.parameters.a.b.c %}x{% endif %}', ['a.b']],
    ['{% if xld.parameters.grain %}x{% endif %}', []],
    ['${ld.parameters.grain == "day" ? "a" : "b"}', ['grain']],
    ['${ld.parameters.orders.grain == "day" ? "a" : "b"}', ['orders.grain']],
    ['${ld.parameters.orders.grain.size == "day" ? "a" : "b"}', []],
    ['SELECT ${ld.parameters.a} + ${ld.parameters.b.c}', ['a', 'b.c']],
];

describe('reference forms that exist today', () => {
    it.each(EXISTING_REFERENCE_FORMS)('%s', (source, expected) => {
        expect(getParameterReferences(source)).toEqual(expected);
    });
});

describe('model date_range references', () => {
    it.each<[string, string[]]>([
        ['${ld.parameters.orders.period.start}', ['orders.period.start']],
        ['${lightdash.parameters.orders.period.end}', ['orders.period.end']],
        [
            '{% if ld.parameters.orders.period.start == "2026-01-01" %}x{% endif %}',
            ['orders.period.start'],
        ],
        [
            '${ld.parameters.orders.period.end == "2026-01-01" ? "a" : "b"}',
            ['orders.period.end'],
        ],
    ])('%s', (source, expected) => {
        expect(getParameterReferences(source)).toEqual(expected);
    });

    const available = getAvailableParameterNames(
        { region: { label: 'Region' } },
        {
            'orders.period': { label: 'Period', type: 'date_range' },
            'orders.status': { label: 'Status' },
        },
    );

    it('exposes a model range only through .start and .end', () => {
        expect(available).toEqual(
            expect.arrayContaining([
                'region',
                'orders.status',
                'orders.period.start',
                'orders.period.end',
            ]),
        );
        expect(available).not.toContain('orders.period');
    });

    it.each([
        [
            'orders.period',
            '"orders.period" can\'t be used on its own — use ${lightdash.parameters.orders.period.start} or ${lightdash.parameters.orders.period.end}',
        ],
        [
            'orders.status.start',
            '"orders.status" has no .start: only date_range parameters have .start and .end',
        ],
        [
            'period.start',
            '"period.start" is a model-level parameter — use the model name prefix: ${lightdash.parameters.orders.period.start}',
        ],
    ])('explains a wrong reference to %s', (reference, hint) => {
        expect(() =>
            validateParameterReferences('orders', [reference], available),
        ).toThrow(hint);
    });

    it('gives no range hint for a model parameter named start', () => {
        const withStart = getAvailableParameterNames(
            {},
            { 'orders.start': { label: 'Start' } },
        );
        expect(() =>
            validateParameterReferences('orders', ['orders'], withStart),
        ).toThrow(/^(?!.*on its own).*Missing parameters: orders/);
    });

    it('rejects a project range end that also names a model parameter', () => {
        expect(() =>
            getAvailableParameterNames(
                { orders: { label: 'Orders', type: 'date_range' } },
                { 'orders.start': { label: 'Start' } },
            ),
        ).toThrow('Parameter references "orders.start" are ambiguous');
    });
});

describe('validateParameterConfiguration with a model date_range', () => {
    it('accepts a date_range without options', () => {
        expect(
            validateParameterConfiguration({
                period: {
                    label: 'Period',
                    type: 'date_range',
                    default: 'inThePast 14 days',
                },
            }),
        ).toEqual({ isValid: true, error: null });
    });

    it('still requires options or custom values on other types', () => {
        expect(
            validateParameterConfiguration({ status: { label: 'Status' } })
                .isValid,
        ).toBe(false);
    });
});
