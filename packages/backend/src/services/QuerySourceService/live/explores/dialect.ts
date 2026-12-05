import {
    getLiveIntegrationCatalogEntry,
    getLiveNativeDialect,
    LQL_DIALECT,
    type ApiConnectorType,
} from '@lightdash/common';
import { getLiveIntegration } from '../registry';

/**
 * What an integration accepts in stored YAML besides LQL: fields written
 * in its own language, which only the vendor runs (`LiveQuery.nativeFields`).
 */
export type LiveNativeFields = {
    /** The language's name, as `dialect` keys say it, such as `hogql`. */
    dialect: string;
    /** The integration, as refusals name it. */
    label: string;
    as: 'sql' | 'apiName';
    check?: (sql: string) => string | undefined;
};

/** The language a YAML field's `sql` is in: LQL unless it says otherwise. */
export const getYamlDialect = (field: { dialect?: string }): string =>
    field.dialect?.trim().toLowerCase() || LQL_DIALECT;

/** Whether a YAML field is written in a language other than LQL. */
export const isVendorDialect = (field: { dialect?: string }): boolean =>
    getYamlDialect(field) !== LQL_DIALECT;

/** The vendor language an integration's YAML fields may use, if any. */
export const getLiveNativeFields = (
    connector: ApiConnectorType,
): LiveNativeFields | undefined => {
    const { nativeFields } = getLiveIntegration(connector).query;
    return nativeFields
        ? {
              ...nativeFields,
              dialect: getLiveNativeDialect(connector),
              label: getLiveIntegrationCatalogEntry(connector).messageLabel,
          }
        : undefined;
};

/** A language's name as people read it in messages. */
export const formatDialect = (dialect: string): string =>
    ({ hogql: 'HogQL', soql: 'SOQL', lql: 'LQL' })[dialect] ?? dialect;
