import { renderLiquidSql } from '../templating/liquidSql';
import { hasLightdashRuntimeReference } from './lightdashSqlVariables';

describe('hasLightdashRuntimeReference', () => {
    test.each([
        '${ld.attributes.region}',
        '${lightdash.attribute.region}',
        '${lightdash.user.email}',
        '${ld.parameters.region}',
        '${lightdash.parameters.orders.region}',
        '{% if ld.parameters.region %}x{% endif %}',
        '{%- case ld.parameters.region -%}{%- endcase -%}',
        "SELECT * FROM t WHERE a = '${ld.attr.region}'",
        '{% if a == "5%" and ld.parameters.region %}x{% endif %}',
        '{% liquid\necho ld.parameters.region %}',
        '{% assign a = "x,y" | split: "," | has_exp: "f", "ld.query.fields contains f" %}{% if a %}1{% else %}2{% endif %}',
        '{% if false %}{% assign ld = 1 %}{% endif %}{{ ld.parameters.region }}',
        '{% assign a = %}{% if ld.query.fields contains "x" %}1{% endif %}',
        '{% for r in lightdash.parameters.region %}{{ r }}{% endfor %}',
        '{% if ld.parameters.region %}x',
        '{% if ld.parameters.region == "EU"',
        '{% if a_ld.parameters.x %}{% endif %}{% assign k = "l" | append: "d" %}{{ [k].parameters.region }}',
        "CASE WHEN build.parameters LIKE '{%' THEN build.parameters END",
        "name LIKE '%{{%' OR {% if ld.parameters.region %}1=1{% endif %}",
    ])('refuses %s', (sql) => {
        expect(hasLightdashRuntimeReference(sql)).toBe(true);
        // stays stable across repeated calls (no stateful regex)
        expect(hasLightdashRuntimeReference(sql)).toBe(true);
    });

    test.each([
        '',
        'analytics.orders',
        '${TABLE}.status',
        '${orders.status} = ${customers.status}',
        "SELECT * FROM t WHERE a = '{ x }'",
        '${other.thing}',
        "name LIKE '{%'",
        "name LIKE '%{{%'",
        "name LIKE '{%' AND name LIKE '%}'",
        "'{{1,2},{3,4}}'::integer[]",
        "name LIKE '${ld.%'",
        "payload LIKE '{%error%}'",
        "payload LIKE '{%comment%}'",
        "payload LIKE '{% include header %}'",
        "body LIKE '%{{ first_name }}%'",
        "'{{1}}'::integer[]",
        "payload LIKE '{{%error%}}'",
        "name = '${ld.query.fields}'",
        "(SELECT * FROM orders AS ld WHERE ld.note LIKE '%{{%' AND ld.active)",
        "SELECT '{{1,2},{3,4}}'::integer[] FROM orders AS ld",
        "ld.note LIKE '{%' AND ld.active AND ld.note LIKE '%}'",
        "SELECT '{{1,2},{3,4}}'::int[], ld.x, '{{5,6},{7,8}}'::int[] FROM t AS ld",
        '{{ ld.parameters.region }}',
        '{{ ld["query"].fields | size }}',
        '{{ld["parameters"]["region"]}}',
        '{% assign r = ld["parameters"] %}{{ r }}',
        "{% if ld['parameters'].region %}x{% endif %}",
        '{{ "}}" | append: ld.parameters.region }}',
        '{{ ["\\u006cd"].parameters.region }}',
    ])('accepts %s', (sql) => {
        expect(hasLightdashRuntimeReference(sql)).toBe(false);
        // the query builder sends it to the warehouse as written
        expect(renderLiquidSql(sql, { region: 'EU' })).toBe(sql);
    });
});
