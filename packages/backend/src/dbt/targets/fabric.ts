import { CreateWarehouseCredentials, WarehouseTypes } from '@lightdash/common';
import type {
    DbtTargetPolicy,
    DbtTargetResult,
} from '../../services/WarehouseClientFactory/CredentialResolver';
import { DEFAULT_THREADS, envVar, envVarReference } from './helpers';

export const fabricTarget = (
    credentials: Extract<
        CreateWarehouseCredentials,
        { type: WarehouseTypes.FABRIC }
    >,
    _policy: DbtTargetPolicy,
): DbtTargetResult => ({
    kind: 'target',
    target: {
        type: WarehouseTypes.FABRIC,
        driver: 'ODBC Driver 18 for SQL Server',
        server: credentials.host,
        port: credentials.port,
        database: credentials.database,
        schema: credentials.schema,
        authentication: 'ServicePrincipal',
        tenant_id: credentials.tenantId,
        client_id: envVarReference('clientId'),
        client_secret: envVarReference('clientSecret'),
        threads: DEFAULT_THREADS,
    },
    environment: {
        [envVar('clientId')]: credentials.clientId,
        [envVar('clientSecret')]: credentials.clientSecret,
    },
});
