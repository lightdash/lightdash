import {
    FabricAuthenticationType,
    ParseError,
    WarehouseTypes,
} from '@lightdash/common';
import { convertFabricSchema } from './fabric';

const servicePrincipalTarget = {
    type: 'fabric',
    driver: 'ODBC Driver 18 for SQL Server',
    server: 'test.datawarehouse.fabric.microsoft.com',
    port: 1444,
    database: 'my_warehouse',
    schema: 'dbo',
    authentication: 'ServicePrincipal',
    tenant_id: 'tenant',
    client_id: 'client',
    client_secret: 'secret',
    threads: 4,
};

const expectedCredentials = {
    type: WarehouseTypes.FABRIC,
    host: 'test.datawarehouse.fabric.microsoft.com',
    port: 1444,
    database: 'my_warehouse',
    schema: 'dbo',
    authenticationType: FabricAuthenticationType.SERVICE_PRINCIPAL,
    tenantId: 'tenant',
    clientId: 'client',
    clientSecret: 'secret',
};

describe('convertFabricSchema', () => {
    test('should parse a service principal target', () => {
        expect(convertFabricSchema(servicePrincipalTarget)).toStrictEqual(
            expectedCredentials,
        );
    });

    test('should default the port to 1433', () => {
        const { port, ...target } = servicePrincipalTarget;

        expect(convertFabricSchema(target)).toStrictEqual({
            ...expectedCredentials,
            port: 1433,
        });
    });

    test('should accept the dbt-fabric key aliases', () => {
        expect(
            convertFabricSchema({
                type: 'fabric',
                host: 'test.datawarehouse.fabric.microsoft.com',
                port: 1444,
                database: 'my_warehouse',
                schema: 'dbo',
                auth: 'ServicePrincipal',
                tenant_id: 'tenant',
                app_id: 'client',
                app_secret: 'secret',
            }),
        ).toStrictEqual(expectedCredentials);
    });

    test.each([
        'serviceprincipal',
        'SERVICEPRINCIPAL',
        'ActiveDirectoryServicePrincipal',
        undefined,
    ])('should accept authentication %s', (authentication) => {
        expect(
            convertFabricSchema({ ...servicePrincipalTarget, authentication }),
        ).toStrictEqual(expectedCredentials);
    });

    test.each(['CLI', 'ActiveDirectoryPassword', 'auto'])(
        'should reject unsupported authentication %s',
        (authentication) => {
            const convert = () =>
                convertFabricSchema({
                    ...servicePrincipalTarget,
                    authentication,
                });

            expect(convert).toThrow(ParseError);
            expect(convert).toThrow(`"authentication: ${authentication}"`);
            expect(convert).toThrow(/ServicePrincipal/);
            expect(convert).toThrow(/--skip-warehouse-catalog/);
        },
    );

    test('should name the missing service principal fields', () => {
        const { client_secret: clientSecret, ...target } =
            servicePrincipalTarget;
        const convert = () => convertFabricSchema(target);

        expect(convert).toThrow(ParseError);
        expect(convert).toThrow(/"client_secret" is required/);
        expect(convert).toThrow(/ServicePrincipal/);
    });

    test('should require a host or server', () => {
        const { server, ...target } = servicePrincipalTarget;

        expect(() => convertFabricSchema(target)).toThrow(/"host" is required/);
    });

    test('should reject a target without a database', () => {
        const { database, ...target } = servicePrincipalTarget;
        const convert = () => convertFabricSchema(target);

        expect(convert).toThrow(ParseError);
        expect(convert).toThrow(/database/);
    });
});
