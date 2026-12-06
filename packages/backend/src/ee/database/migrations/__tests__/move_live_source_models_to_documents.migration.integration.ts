import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../../testing/migratedDatabase';
import { ProjectModelDocumentModel } from '../../../models/ProjectModelDocumentModel';
import {
    down,
    up,
} from '../20261206130000_move_live_source_models_to_documents';

describe('Moving live source models to model documents on PostgreSQL', () => {
    let migrated: MigratedDatabase;
    let model: ProjectModelDocumentModel;
    let organizationUuid: string;
    let organizationId: number;
    let userUuid: string;
    let projectUuid: string;

    beforeAll(async () => {
        migrated = await createMigratedDatabase();
        model = new ProjectModelDocumentModel({ database: migrated.database });
        const [organization] = await migrated
            .database('organizations')
            .insert({ organization_name: 'Live models' })
            .returning(['organization_id', 'organization_uuid']);
        organizationUuid = organization.organization_uuid;
        organizationId = organization.organization_id;
        const [user] = await migrated
            .database('users')
            .insert({ first_name: 'Live', last_name: 'Editor' } as never)
            .returning('user_uuid');
        userUuid = user.user_uuid;
    });

    beforeEach(async () => {
        const [project] = await migrated
            .database('projects')
            .insert({
                name: 'Live models project',
                organization_id: organizationId,
            } as never)
            .returning('project_uuid');
        projectUuid = project.project_uuid;
    });

    afterAll(async () => migrated?.destroy());

    const liveSource = async (apiSource: object) => {
        const [{ external_connection_uuid: uuid }] = await migrated
            .database('external_connections')
            .insert({
                project_uuid: projectUuid,
                organization_uuid: organizationUuid,
                name: 'Stripe',
                slug: `stripe-${projectUuid}`,
                type: 'api',
                origin: 'https://api.stripe.com',
                connection_kind: 'live_source',
                api_source: JSON.stringify(apiSource),
            } as never)
            .returning('external_connection_uuid');
        return uuid as string;
    };

    const change = (
        uuid: string,
        {
            changeSet,
            model: name,
            source,
            before,
            after,
            at,
        }: {
            changeSet: string;
            model: string;
            source: string;
            before: string | null;
            after: string | null;
            at: string;
        },
    ) =>
        migrated.database('live_source_model_changes').insert({
            // Backdated, which the table's insert type leaves out
            ...({ created_at: at } as object),
            external_connection_uuid: uuid,
            change_set_uuid: changeSet,
            model: name,
            source: source as never,
            content_before: before,
            content_after: after,
            created_by_user_uuid: userUuid,
        });

    const run = () => migrated.database.transaction(up);

    test('copies saved models and their history, once', async () => {
        const stripe = await liveSource({
            sourceName: 'stripe',
            models: {
                charges: { yaml: 'charges v2', lastEdit: null },
                refunds: { yaml: 'refunds v1', lastEdit: null },
            },
        });
        await change(stripe, {
            changeSet: '00000000-0000-4000-8000-000000000001',
            model: 'charges',
            source: 'edit',
            before: 'charges generated',
            after: 'charges v1',
            at: '2026-12-01T10:00:00Z',
        });
        await change(stripe, {
            changeSet: '00000000-0000-4000-8000-000000000002',
            model: 'charges',
            source: 'refresh',
            before: 'charges v1',
            after: 'charges v1 refreshed',
            at: '2026-12-02T10:00:00Z',
        });
        await change(stripe, {
            changeSet: '00000000-0000-4000-8000-000000000003',
            model: 'charges',
            source: 'as_code',
            before: 'charges v1',
            after: 'charges v2',
            at: '2026-12-03T10:00:00Z',
        });
        await change(stripe, {
            changeSet: '00000000-0000-4000-8000-000000000004',
            model: 'disputes',
            source: 'reset',
            before: 'disputes v1',
            after: 'disputes generated',
            at: '2026-12-04T10:00:00Z',
        });

        await run();
        await run();

        expect(await model.findDocumentsForLiveSource(stripe)).toEqual([
            { name: 'stripe_charges', content: 'charges v2', version: 2 },
            { name: 'stripe_refunds', content: 'refunds v1', version: 1 },
        ]);
        const charges = await model.findModelHistory(
            projectUuid,
            'stripe_charges',
        );
        expect(
            charges.map(({ source, contentBefore, contentAfter }) => [
                source,
                contentBefore,
                contentAfter,
            ]),
        ).toEqual([
            ['as_code', 'charges v1', 'charges v2'],
            ['edit', 'charges generated', 'charges v1'],
        ]);
        expect(
            await model.findModelHistory(projectUuid, 'stripe_refunds'),
        ).toMatchObject([
            {
                source: 'backfill',
                contentBefore: null,
                contentAfter: 'refunds v1',
            },
        ]);
        expect(
            await model.findModelHistory(projectUuid, 'stripe_disputes'),
        ).toMatchObject([
            { source: 'reset', contentAfter: 'disputes generated' },
        ]);
        // Warehouse models are untouched
        expect(await model.findDocuments(projectUuid)).toEqual([]);
    });

    test('leaves a source whose model names the project already uses in its settings', async () => {
        const stripe = await liveSource({
            sourceName: 'stripe',
            models: { charges: { yaml: 'charges v1', lastEdit: null } },
        });
        await migrated.database('project_model_documents').insert({
            project_uuid: projectUuid,
            external_connection_uuid: null,
            name: 'stripe_charges',
            content: 'a warehouse model',
            document_version: 1,
        });

        await run();

        expect(await model.findDocumentsForLiveSource(stripe)).toEqual([]);
        expect(await model.findDocuments(projectUuid)).toEqual([
            {
                name: 'stripe_charges',
                content: 'a warehouse model',
                version: 1,
            },
        ]);
    });

    test('down removes the live documents and their history', async () => {
        const stripe = await liveSource({
            sourceName: 'stripe',
            models: { charges: { yaml: 'charges v1', lastEdit: null } },
        });
        await run();
        await migrated.database.transaction(down);

        expect(await model.findDocumentsForLiveSource(stripe)).toEqual([]);
        expect(
            await model.findModelHistory(projectUuid, 'stripe_charges'),
        ).toEqual([]);
        await run();
        expect(await model.findDocumentsForLiveSource(stripe)).toHaveLength(1);
    });
});
