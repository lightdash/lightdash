/**
 * Converter to transform Lightdash YAML models to DbtModelNode format
 * This allows Lightdash models to be processed through the existing translator.ts pipeline
 */

import { isLiveSourceModel } from '../lightdash/liveSourceModels';
import {
    getLatestSupportedDbtManifestVersion,
    isLightdashYamlModelNode,
    type DbtColumnLightdashDimension,
    type DbtManifest,
    type DbtModelColumn,
    type DbtModelLightdashConfig,
    type DbtModelNode,
    type DbtRawModelNode,
    type SupportedDbtAdapter,
} from '../types/dbt';
import { ParseError } from '../types/errors';
import type { DimensionType } from '../types/field';
import {
    type LightdashModel,
    type LightdashModelDimension,
    type LightdashModelWithSource,
} from '../types/lightdashModel';

/**
 * Convert a Lightdash YAML model to DbtModelNode format
 * This enables reuse of the existing convertTable and convertExplores functions
 */
export function convertLightdashModelToDbtModel(
    model: LightdashModel,
    sourcePath?: string,
): DbtModelNode {
    if (isLiveSourceModel(model)) {
        throw new ParseError(
            `Lightdash model "${model.name}" reads live source "${model.live_source}", not the warehouse`,
        );
    }
    // Generate a unique ID for this model
    const uniqueId = `model.lightdash.${model.name}`;

    // sql_from can be either a table reference (e.g., 'schema.table') or a SQL query
    // Maps directly to DbtModelLightdashConfig.sql_from
    const sqlFrom = model.sql_from;

    // Convert dimensions to dbt column format
    const columns: Record<string, DbtModelColumn> = {};

    model.dimensions.forEach((dimension: LightdashModelDimension) => {
        // LightdashModelDimension extends DbtColumnLightdashDimension, so we can safely
        // extract the properties that match DbtColumnLightdashDimension
        const dimensionConfig: DbtColumnLightdashDimension = {
            name: dimension.name,
            label: dimension.label,
            type: dimension.type,
            description: dimension.description,
            sql: dimension.sql,
            time_intervals: dimension.time_intervals,
            hidden: dimension.hidden,
            round: dimension.round,
            format: dimension.format,
            group_label: dimension.group_label,
            groups: dimension.groups,
            colors: dimension.colors,
            urls: dimension.urls,
            required_attributes: dimension.required_attributes,
            any_attributes: dimension.any_attributes,
            ai_hint: dimension.ai_hint,
            tags: dimension.tags,
            compact: dimension.compact,
        };

        columns[dimension.name] = {
            name: dimension.name,
            description: dimension.description,
            data_type: dimension.type as DimensionType,
            meta: {
                dimension: dimensionConfig,
                // LightdashModelMetric is compatible with DbtColumnLightdashMetric
                metrics: dimension.metrics,
                // LightdashModelAdditionalDimension extends DbtColumnLightdashAdditionalDimension (compatible types)
                additional_dimensions: dimension.additional_dimensions,
            },
        };
    });

    // Build the meta block with model-level configuration
    // LightdashModel extends DbtModelLightdashConfig, so we extract those properties
    const modelConfig: DbtModelLightdashConfig = {
        label: model.label,
        combine_joined_fields: model.combine_joined_fields,
        description: model.description,
        metrics: model.metrics,
        sets: model.sets,
        order_fields_by: model.order_fields_by,
        group_label: model.group_label,
        groups: model.groups,
        sql_filter: model.sql_filter,
        sql_where: model.sql_where,
        sql_from: sqlFrom, // from_sql maps directly to sql_from
        required_attributes: model.required_attributes,
        any_attributes: model.any_attributes,
        group_details: model.group_details,
        default_time_dimension: model.default_time_dimension,
        spotlight: model.spotlight,
        joins: model.joins,
        required_filters: model.required_filters,
        default_filters: model.default_filters,
        explores: model.explores,
        hidden: model.hidden,
        ai_hint: model.ai_hint,
        parameters: model.parameters,
        primary_key: model.primary_key,
        pre_aggregates: model.pre_aggregates,
    };

    // Create a DbtModelNode that mimics what dbt would produce
    // Note: database, schema, relation_name are placeholder values since sql_from is used
    return {
        unique_id: uniqueId,
        resource_type: 'model',
        name: model.name,
        database: 'db-error',
        schema: 'schema-error',
        alias: model.name,
        description: model.description || '',
        columns,
        meta: modelConfig,
        config: {
            materialized: 'view',
            meta: modelConfig,
        },
        tags: [],
        path: sourcePath ?? `lightdash/models/${model.name}.yml`,
        patch_path: `lightdash://${sourcePath ?? `${model.name}.yml`}`,
        depends_on: {
            nodes: [],
            macros: [],
        },
        refs: [],
        sources: [],
        compiled: true,
        compiled_code: sqlFrom,
        // Required by CompiledModelNode
        fqn: [model.name],
        raw_code: sqlFrom,
        language: 'sql' as const,
        package_name: 'lightdash',
        original_file_path: sourcePath ?? `lightdash/models/${model.name}.yml`,
        checksum: {
            name: 'sha256',
            checksum: '',
        },
    };
}

/**
 * Convert multiple Lightdash models to DbtModelNode format
 */
export function convertLightdashModelsToDbtModels(
    models: LightdashModel[],
): DbtModelNode[] {
    return models.map((model) => convertLightdashModelToDbtModel(model));
}

export const getLightdashYamlProjectName = (location: string): string =>
    `lightdash_yaml_${location
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')}`;

export const getLightdashYamlProjectNameSuffix = (sourceUuid: string): string =>
    `_${sourceUuid.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

export const convertLightdashModelsToDbtManifest = ({
    models,
    adapterType,
    projectName,
}: {
    models: LightdashModelWithSource[];
    adapterType: SupportedDbtAdapter;
    projectName: string;
}): DbtManifest => ({
    metadata: {
        project_name: projectName,
        dbt_schema_version: `https://schemas.getdbt.com/dbt/manifest/${getLatestSupportedDbtManifestVersion()}.json`,
        generated_at: new Date().toISOString(),
        adapter_type: adapterType,
    },
    nodes: Object.fromEntries(
        models.map((model) => {
            if (
                model.dimensions.some(
                    (dimension) => dimension.name === '__proto__',
                )
            ) {
                throw new ParseError(
                    `Invalid Lightdash model in ${model.sourcePath}: the dimension name "__proto__" is reserved. Rename the dimension.`,
                );
            }
            const node = convertLightdashModelToDbtModel(
                model,
                model.sourcePath,
            );
            const uniqueId = `model.${projectName}.${model.name}`;
            return [
                uniqueId,
                {
                    ...node,
                    unique_id: uniqueId,
                    package_name: projectName,
                    fqn: [projectName, model.name],
                    lightdash_yaml_model: true,
                },
            ];
        }),
    ) as DbtManifest['nodes'],
    metrics: {},
    docs: {},
});

const renameLightdashYamlManifest = (
    manifest: DbtManifest,
    projectName: string,
): DbtManifest => ({
    ...manifest,
    metadata: { ...manifest.metadata, project_name: projectName },
    nodes: Object.fromEntries(
        Object.values(manifest.nodes).map((node) => {
            const model = node as DbtRawModelNode;
            const uniqueId = `model.${projectName}.${model.name}`;
            return [
                uniqueId,
                {
                    ...model,
                    unique_id: uniqueId,
                    package_name: projectName,
                    fqn: [projectName, model.name],
                },
            ];
        }),
    ) as DbtManifest['nodes'],
});

export const withUniqueLightdashYamlProjectNames = <
    T extends {
        name: string;
        precedence: number;
        dbtSourceUuid: string;
        manifest: DbtManifest;
    },
>(
    sources: T[],
): T[] => {
    const usedProjectNames = new Set<string>();
    const renamed = new Map<T, T>();
    [...sources]
        .sort(
            (a, b) =>
                a.precedence - b.precedence || a.name.localeCompare(b.name),
        )
        .forEach((source) => {
            const projectName = source.manifest.metadata.project_name;
            const isLightdashYaml =
                Object.values(source.manifest.nodes).length > 0 &&
                Object.values(source.manifest.nodes).every(
                    isLightdashYamlModelNode,
                );
            if (
                projectName === undefined ||
                !isLightdashYaml ||
                !usedProjectNames.has(projectName)
            ) {
                if (projectName !== undefined)
                    usedProjectNames.add(projectName);
                return;
            }
            const uniqueProjectName = `${projectName}${getLightdashYamlProjectNameSuffix(source.dbtSourceUuid)}`;
            usedProjectNames.add(uniqueProjectName);
            renamed.set(source, {
                ...source,
                manifest: renameLightdashYamlManifest(
                    source.manifest,
                    uniqueProjectName,
                ),
            });
        });
    return sources.map((source) => renamed.get(source) ?? source);
};
