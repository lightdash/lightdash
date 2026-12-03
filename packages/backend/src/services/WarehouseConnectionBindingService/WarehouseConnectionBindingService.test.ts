import { Ability } from '@casl/ability';
import {
    ParameterError,
    type DbtSourceBindings,
    type PossibleAbilities,
} from '@lightdash/common';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { type WarehouseConnectionCompileModel } from '../../models/WarehouseConnectionCompileModel/WarehouseConnectionCompileModel';
import { WarehouseConnectionBindingService } from './WarehouseConnectionBindingService';

const organizationUuid = 'organization-uuid';
const projectUuid = 'project-uuid';
const primarySourceUuid = 'primary-source-uuid';
const originalUuid = 'original-connection-uuid';
const replicaUuid = 'replica-connection-uuid';

const account = fromSession(
    {
        ...defaultSessionUser,
        organizationUuid,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: 'manage' },
        ]),
    },
    'session-cookie',
);

const bindings = (primaryOnReplica: boolean): DbtSourceBindings => ({
    connections: [
        {
            warehouseConnectionUuid: originalUuid,
            name: 'Original',
            isOriginal: true,
        },
        {
            warehouseConnectionUuid: replicaUuid,
            name: 'Replica',
            isOriginal: false,
        },
    ],
    sources: primaryOnReplica
        ? [
              {
                  projectDbtSourceUuid: primarySourceUuid,
                  warehouseConnectionUuid: replicaUuid,
              },
          ]
        : [],
});

const buildService = ({
    flagEnabled,
    primaryOnReplica,
}: {
    flagEnabled: boolean;
    primaryOnReplica: boolean;
}) => {
    const warehouseConnectionCompileModel = {
        getDbtSourceBindings: vi.fn(async () => bindings(primaryOnReplica)),
        bindPrimaryDbtSource: vi.fn(async () => undefined),
        bindDbtSource: vi.fn(async () => undefined),
    };
    const service = new WarehouseConnectionBindingService({
        projectModel: {
            getSummary: vi.fn(async () => ({
                organizationUuid,
                projectUuid,
                name: 'Project',
            })),
            getDbtSourceIdentity: vi.fn(async () => ({
                dbtSourceUuid: primarySourceUuid,
                dbtSourceName: 'dbt_project',
            })),
        } as never,
        warehouseConnectionCompileModel:
            warehouseConnectionCompileModel as unknown as WarehouseConnectionCompileModel,
        warehouseConnectionModel: {
            getProject: vi.fn(async () => ({ originalWarehouseType: null })),
        } as never,
        credentialPolicy: { assertCanWriteWarehouseConnection: vi.fn() },
        analytics: { track: vi.fn() },
        featureFlagModel: {
            get: vi.fn(async ({ featureFlagId }) => ({
                id: featureFlagId,
                enabled: flagEnabled,
            })),
        },
    });
    return { service, warehouseConnectionCompileModel };
};

describe('WarehouseConnectionBindingService.bindDbtSource with the flag off', () => {
    test.each([
        { target: null, name: 'no connection' },
        { target: originalUuid, name: 'the original connection' },
    ])(
        'moves a first source bound to another connection back to $name',
        async ({ target }) => {
            const { service, warehouseConnectionCompileModel } = buildService({
                flagEnabled: false,
                primaryOnReplica: true,
            });

            await service.bindDbtSource(
                account,
                projectUuid,
                primarySourceUuid,
                target,
            );

            expect(
                warehouseConnectionCompileModel.bindPrimaryDbtSource,
            ).toHaveBeenCalledWith(projectUuid, null);
        },
    );

    test('still refuses to move the first source to another connection', async () => {
        const { service, warehouseConnectionCompileModel } = buildService({
            flagEnabled: false,
            primaryOnReplica: true,
        });

        await expect(
            service.bindDbtSource(
                account,
                projectUuid,
                primarySourceUuid,
                replicaUuid,
            ),
        ).rejects.toThrow(
            new ParameterError(
                'The primary dbt source always runs on the original connection',
            ),
        );
        expect(
            warehouseConnectionCompileModel.bindPrimaryDbtSource,
        ).not.toHaveBeenCalled();
    });

    test('still refuses a write for a first source that is on the original connection', async () => {
        const { service, warehouseConnectionCompileModel } = buildService({
            flagEnabled: false,
            primaryOnReplica: false,
        });

        await expect(
            service.bindDbtSource(
                account,
                projectUuid,
                primarySourceUuid,
                null,
            ),
        ).rejects.toThrow(ParameterError);
        expect(
            warehouseConnectionCompileModel.bindPrimaryDbtSource,
        ).not.toHaveBeenCalled();
    });
});

describe('WarehouseConnectionBindingService.bindDbtSource with the flag on', () => {
    test('moves the first source only when no compile of the project runs', async () => {
        const { service, warehouseConnectionCompileModel } = buildService({
            flagEnabled: true,
            primaryOnReplica: false,
        });

        await service.bindDbtSource(
            account,
            projectUuid,
            primarySourceUuid,
            replicaUuid,
        );

        expect(
            warehouseConnectionCompileModel.bindPrimaryDbtSource,
        ).toHaveBeenCalledWith(projectUuid, replicaUuid, {
            refuseDuringCompile: true,
        });
    });
});
