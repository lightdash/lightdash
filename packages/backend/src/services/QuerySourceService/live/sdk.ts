/**
 * Everything an integration under `integrations/` may import from the
 * engine. An integration imports only this module, `@lightdash/common`,
 * zod and its own folder (Google sources also share `integrations/google`),
 * so the engine can change behind it.
 */

// The contract
export {
    ALL_PUSHDOWN_REFUSED,
    REPORTS_PUSHDOWN,
    assertMaxRows,
    defineLiveCatalog,
    defineLiveIntegration,
    formatTestCount,
    jsonRequest,
    readRule,
    toLiveModelName,
} from './integration';
export type {
    LiveIntegrationSpec,
    LiveRateLimits,
    LiveUseCases,
} from './spec/types';
export type {
    LiveColumn,
    LiveConnection,
    LiveExtension,
    LiveExtraFields,
    LiveCatalogExtension,
    LiveCatalogSource,
    LiveModel,
    LiveModels,
    LiveQuery,
    LiveHttpRequest,
    LiveHttpResponse,
    LiveLimits,
    LiveRunArgs,
    LiveRunResult,
    LiveRuntime,
    LiveStorageHost,
    LiveTestSummary,
} from './types';

// The catalog and its default models
export {
    ADDITIVE,
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    column,
    NON_ADDITIVE,
    ratio,
    toLiveColumnKey,
    toLiveDefaultFields,
    toLiveDefaultModel,
    toUniqueLiveColumnKeys,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveColumnRegroup,
    type LiveDefaultModel,
    type LiveModelDimension,
    type LiveModelMetric,
} from './catalog/catalog';

// Explores and fields
export {
    getActiveFilterRules,
    getApiName,
    getLiveDefinitionName,
    getLiveExplore,
    getLiveExploreApiName,
    getLiveRequestLimit,
    toFieldCombinationIssue,
    toLiveQueryError,
    type LiveCompiledRequest,
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveMetricDefinition,
    type LivePeriodFormat,
} from './explores/definition';

// Compiling and running queries
export {
    formatVendorDetail,
    parseRetryAfterSeconds,
    readVendorDetail,
    toLiveHttpError,
    toNotEnabledError,
    withVendorDetail,
    type LiveHttpErrorMessages,
    type LiveVendorDetail,
} from './httpErrors';
export {
    getCurrentPeriodDateRange,
    getIsoDateInTimeZone,
    getLiveDateRange,
    resolveAbsoluteDateRange,
    splitDateRangeFilter,
    toAbsoluteDateRange,
    type LiveDateBound,
} from './query/dateRange';
export { escapeRe2 } from './query/escapeRe2';
export { getGrainIssues, type LiveGrain } from './query/grain';
export { getFinestLevel, isFinerLevel } from './query/levels';
export { refuseLiveQuery } from './query/refuse';
export { readRowsWithinCap, tooManyRowsError } from './query/rows';
export type { LiveQueryResult } from './query/run';

// SQL integrations reuse the warehouse query builder
export { compileMetricQuery } from '../../../queryCompiler';
export { MetricQueryBuilder } from '../../../utils/QueryBuilder/MetricQueryBuilder';

// Storage: integrations that read files
export {
    defineStorageCatalog,
    readStorageTableApiName,
    STORAGE_FILTERS_BY_TYPE,
    toStorageTableKey,
    type StorageMetadata,
} from './storage/catalog';
export {
    findStorageFormat,
    type StorageColumn,
    type StorageFileRead,
    type StorageFileTable,
    type StorageFormat,
} from './storage/formats/format';
export {
    browseAll,
    type StorageClient,
    type StorageFile,
    type StorageItem,
    type StoragePage,
    type StorageSelection,
    type StorageSystem,
} from './storage/system';
export { CSV_FORMAT } from './storage/formats/csv';
export { PARQUET_FORMAT } from './storage/formats/parquet';
export { STORAGE_FORMATS } from './storage/formats';
export { XLSX_FORMAT } from './storage/formats/xlsx';
export { defineStorageIntegration } from './storage/integration';
