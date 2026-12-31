import {
    CreateFabricCredentials,
    FabricAuthenticationType,
    ParseError,
    WarehouseTypes,
} from '@lightdash/common';
import betterAjvErrors from '@sidvind/better-ajv-errors';
import { JSONSchemaType } from 'ajv';
import { ajv } from '../../ajv';
import { Target } from '../types';

// dbt-fabric accepts `server`, `auth`, `app_id` and `app_secret` as aliases of
// `host`, `authentication`, `client_id` and `client_secret`.
export type FabricTarget = {
    type: 'fabric';
    host?: string;
    server?: string;
    port?: number;
    database: string;
    schema: string;
    authentication?: string;
    auth?: string;
    tenant_id?: string;
    client_id?: string;
    app_id?: string;
    client_secret?: string;
    app_secret?: string;
    threads?: number;
};

export const fabricSchema: JSONSchemaType<FabricTarget> = {
    type: 'object',
    properties: {
        type: {
            type: 'string',
            enum: ['fabric'],
        },
        host: {
            type: 'string',
            nullable: true,
        },
        server: {
            type: 'string',
            nullable: true,
        },
        port: {
            type: 'integer',
            nullable: true,
        },
        database: {
            type: 'string',
        },
        schema: {
            type: 'string',
        },
        authentication: {
            type: 'string',
            nullable: true,
        },
        auth: {
            type: 'string',
            nullable: true,
        },
        tenant_id: {
            type: 'string',
            nullable: true,
        },
        client_id: {
            type: 'string',
            nullable: true,
        },
        app_id: {
            type: 'string',
            nullable: true,
        },
        client_secret: {
            type: 'string',
            nullable: true,
        },
        app_secret: {
            type: 'string',
            nullable: true,
        },
        threads: {
            type: 'number',
            nullable: true,
        },
    },
    required: ['type', 'database', 'schema'],
};

const DEFAULT_PORT = 1433;

// dbt-fabric normalises both spellings to ActiveDirectoryServicePrincipal
const SERVICE_PRINCIPAL_AUTHENTICATIONS = [
    'serviceprincipal',
    'activedirectoryserviceprincipal',
];

const SKIP_FLAGS_HINT =
    'To continue without a warehouse connection, use --skip-warehouse-catalog (deploy also needs --no-warehouse-credentials when creating a project).';

const unsupportedAuthError = (reason: string) =>
    new ParseError(
        `Lightdash CLI can't connect to Microsoft Fabric with this profile: ${reason}\n${SKIP_FLAGS_HINT}`,
    );

export const convertFabricSchema = (
    target: Target,
): CreateFabricCredentials => {
    const validate = ajv.compile<FabricTarget>(fabricSchema);

    if (validate(target)) {
        const authentication = target.authentication ?? target.auth;
        // The default differs between dbt-fabric versions, so a target without
        // `authentication` is only accepted when it carries the service principal fields.
        if (
            authentication !== undefined &&
            !SERVICE_PRINCIPAL_AUTHENTICATIONS.includes(
                authentication.trim().toLowerCase(),
            )
        ) {
            throw unsupportedAuthError(
                `"authentication: ${authentication}" is not supported. The only supported method is "authentication: ServicePrincipal" with "tenant_id", "client_id" and "client_secret".`,
            );
        }

        const host = target.host ?? target.server;
        const servicePrincipal = {
            tenant_id: target.tenant_id,
            client_id: target.client_id ?? target.app_id,
            client_secret: target.client_secret ?? target.app_secret,
        };
        const missingFields = Object.entries({ host, ...servicePrincipal })
            .filter(([, value]) => !value)
            .map(([key]) => `"${key}"`);
        if (
            !host ||
            !servicePrincipal.tenant_id ||
            !servicePrincipal.client_id ||
            !servicePrincipal.client_secret
        ) {
            throw new ParseError(
                `Couldn't read profiles.yml file for ${target.type}:\n${missingFields.join(', ')} ${missingFields.length > 1 ? 'are' : 'is'} required for "authentication: ServicePrincipal", the only authentication method Lightdash supports for Microsoft Fabric`,
            );
        }

        return {
            type: WarehouseTypes.FABRIC,
            host,
            port: target.port ?? DEFAULT_PORT,
            database: target.database,
            schema: target.schema,
            authenticationType: FabricAuthenticationType.SERVICE_PRINCIPAL,
            tenantId: servicePrincipal.tenant_id,
            clientId: servicePrincipal.client_id,
            clientSecret: servicePrincipal.client_secret,
        };
    }

    const errs = betterAjvErrors(fabricSchema, target, validate.errors || []);
    throw new ParseError(
        `Couldn't read profiles.yml file for ${target.type}:\n${errs}`,
    );
};
