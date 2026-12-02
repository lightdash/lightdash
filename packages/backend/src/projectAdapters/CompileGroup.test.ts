import { DbtProjectType } from '@lightdash/common';
import { type BoundProjectDbtSource } from '../models/ProjectDbtSourcesModel';
import { type CompileConnection } from '../models/WarehouseConnectionCompileModel/WarehouseConnectionCompileModel';
import { planCompileGroups } from './CompileGroup';

const connection = (
    warehouseConnectionUuid: string,
    isOriginal: boolean,
): CompileConnection => ({
    warehouseConnectionUuid,
    name: warehouseConnectionUuid,
    isOriginal,
    listAllDatabases: false,
    additionalDatabases: [],
});

const source = (
    name: string,
    warehouseConnectionUuid: string | null,
    isPrimary = false,
): BoundProjectDbtSource => ({
    projectDbtSourceUuid: `${name}-uuid`,
    projectUuid: 'project',
    name,
    isPrimary,
    precedence: isPrimary ? 0 : 1,
    dbtConnection: { type: DbtProjectType.NONE },
    warehouseLocation: { database: null, schema: null },
    hasCredentialError: false,
    createdAt: new Date('2026-12-02'),
    updatedAt: new Date('2026-12-02'),
    warehouseConnectionUuid,
});

const connections = [
    connection('original', true),
    connection('replica', false),
];
const names = (plans: ReturnType<typeof planCompileGroups>) =>
    plans.map((plan) => ({
        connection: plan.connectionName,
        sources: plan.sources.map(({ name }) => name),
    }));

describe('planCompileGroups', () => {
    it('leaves the primary source out of the plans when it is not rebound', () => {
        expect(
            names(
                planCompileGroups({
                    connections,
                    sources: [source('finance', null)],
                }),
            ),
        ).toEqual([{ connection: 'original', sources: ['finance'] }]);
    });

    it('plans a rebound primary source in the group of its connection', () => {
        expect(
            names(
                planCompileGroups({
                    connections,
                    sources: [source('finance', null)],
                    reboundPrimarySource: source('primary', 'replica', true),
                }),
            ),
        ).toEqual([
            { connection: 'original', sources: ['finance'] },
            { connection: 'replica', sources: ['primary'] },
        ]);
    });

    it('keeps an empty original group when every source runs on another connection', () => {
        expect(
            names(
                planCompileGroups({
                    connections,
                    sources: [source('finance', 'replica')],
                    reboundPrimarySource: source('primary', 'replica', true),
                }),
            ),
        ).toEqual([
            { connection: 'original', sources: [] },
            { connection: 'replica', sources: ['primary', 'finance'] },
        ]);
    });
});
