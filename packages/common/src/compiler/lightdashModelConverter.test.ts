import { isLightdashYamlModelNode, SupportedDbtAdapter } from '../types/dbt';
import { DimensionType } from '../types/field';
import type { LightdashModel } from '../types/lightdashModel';
import {
    convertLightdashModelsToDbtManifest,
    convertLightdashModelToDbtModel,
    getLightdashYamlProjectName,
} from './lightdashModelConverter';

describe('convertLightdashModelToDbtModel', () => {
    it('preserves pre-aggregates in model meta', () => {
        const model: LightdashModel = {
            type: 'model',
            name: 'orders',
            sql_from: 'jaffle.orders',
            dimensions: [
                {
                    name: 'order_date',
                    type: DimensionType.DATE,
                    sql: '${TABLE}.order_date',
                },
            ],
            pre_aggregates: [
                {
                    name: 'orders_rollup',
                    dimensions: ['order_date'],
                    metrics: ['order_count'],
                    materialization_role: {
                        email: 'materialize@acme.com',
                        attributes: {
                            allowed_regions: ['EMEA'],
                        },
                    },
                },
            ],
        };

        const dbtModel = convertLightdashModelToDbtModel(model);

        expect(dbtModel.meta.pre_aggregates).toEqual(model.pre_aggregates);
        expect(dbtModel.config?.meta?.pre_aggregates).toEqual(
            model.pre_aggregates,
        );
    });

    it('refuses a model that reads a live source', () => {
        const model: LightdashModel = {
            type: 'model',
            name: 'google_analytics_report',
            live_source: 'google_analytics',
            sql_from: 'report',
            dimensions: [
                {
                    name: 'date',
                    type: DimensionType.DATE,
                    sql: '${TABLE}.date',
                },
            ],
        };

        expect(() => convertLightdashModelToDbtModel(model)).toThrow(
            'reads live source "google_analytics", not the warehouse',
        );
    });
});

describe('convertLightdashModelsToDbtManifest', () => {
    const model = (name: string) => ({
        type: 'model' as const,
        name,
        sql_from: `jaffle.${name}`,
        sourcePath: `models/${name}.yml`,
        dimensions: [
            { name: 'id', type: DimensionType.NUMBER, sql: '${TABLE}.id' },
        ],
    });

    it('names the project after the repository and folder', () => {
        expect(
            getLightdashYamlProjectName('Acme/Analytics/lightdash-only-demo/'),
        ).toBe('lightdash_yaml_acme_analytics_lightdash_only_demo');
    });

    it('marks every model as a Lightdash YAML model of its own project', () => {
        const manifest = convertLightdashModelsToDbtManifest({
            models: [model('orders'), model('customers')],
            adapterType: SupportedDbtAdapter.POSTGRES,
            projectName: 'lightdash_yaml_acme_analytics',
        });

        expect(Object.keys(manifest.nodes)).toEqual([
            'model.lightdash_yaml_acme_analytics.orders',
            'model.lightdash_yaml_acme_analytics.customers',
        ]);
        expect(
            Object.values(manifest.nodes).map((node) => [
                node.unique_id,
                isLightdashYamlModelNode(node),
            ]),
        ).toEqual([
            ['model.lightdash_yaml_acme_analytics.orders', true],
            ['model.lightdash_yaml_acme_analytics.customers', true],
        ]);
        expect(manifest.metadata).toMatchObject({
            adapter_type: SupportedDbtAdapter.POSTGRES,
            project_name: 'lightdash_yaml_acme_analytics',
        });
    });
});
