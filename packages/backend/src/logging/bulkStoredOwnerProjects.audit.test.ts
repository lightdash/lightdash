import { defineAbility, subject, type Ability } from '@casl/ability';
import type { ForcedSubject } from '@casl/ability/dist/types/types';
import {
    OrganizationMemberRole,
    type CaslSubjectNames,
} from '@lightdash/common';
import { registerAuditProjectOrganizationLookup } from './auditResourceOwner';
import {
    CaslAuditWrapper,
    type AuditableUser,
    type AuditLogger,
} from './caslAuditWrapper';
import { logAuditEvent, winstonLogger } from './winston';

const ORG_A = 'abcdef01-aaaa-4bbb-8ccc-dddddddddddd';
const ORG_B = 'fedcba98-eeee-4fff-8aaa-bbbbbbbbbbbb';
const PROJECT_P = 'c0ffee00-cccc-4ddd-8eee-ffffffffffff';
const PROJECT_Q = 'd00dfeed-cccc-4ddd-8eee-ffffffffffff';

const STORED_PROJECT_OWNERS: Record<string, string> = {
    [PROJECT_P]: ORG_A,
    [PROJECT_Q]: ORG_B,
};

type Chart = {
    id: string;
    projectUuid: string;
    storedOwner: string | undefined;
};

type Written = {
    level: string;
    organizationRelation: string;
    crossOrganization?: boolean;
    resource: {
        projectUuid?: string;
        projectOrganizationUuid?: string;
        storedOwnerOrganizationUuid?: string;
        metadata: { resources: { savedChartUuid: string }[] };
    };
};

const actor: AuditableUser = {
    userUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Example',
    organizationUuid: ORG_A,
    role: OrganizationMemberRole.EDITOR,
};

const wrapper = (auditEnabled = true) =>
    new CaslAuditWrapper(
        defineAbility((can) => {
            can('view', 'SavedChart', { organizationUuid: ORG_A });
        }) as unknown as Ability,
        actor,
        { auditLogger: logAuditEvent as AuditLogger, auditEnabled },
    );

const subjects = (charts: Chart[]) =>
    charts.map(
        ({ id, projectUuid }) =>
            subject('SavedChart', {
                organizationUuid: ORG_A,
                projectUuid,
                metadata: { savedChartUuid: id },
            }) as unknown as ForcedSubject<CaslSubjectNames> & {
                organizationUuid: string;
                metadata: Record<string, unknown>;
            },
    );

const provenance = (charts: Chart[]) =>
    charts.map(({ storedOwner }) => ({
        storedOwnerOrganizationUuid: storedOwner,
    }));

const C1: Chart = { id: 'c1', projectUuid: PROJECT_P, storedOwner: ORG_A };
const C2: Chart = { id: 'c2', projectUuid: PROJECT_P, storedOwner: ORG_B };
const C3: Chart = { id: 'c3', projectUuid: PROJECT_Q, storedOwner: ORG_B };

const permutations = <T>(items: T[]): T[][] =>
    items.length <= 1
        ? [items]
        : items.flatMap((item, index) =>
              permutations([
                  ...items.slice(0, index),
                  ...items.slice(index + 1),
              ]).map((rest) => [item, ...rest]),
          );

describe('bulk checks whose stated owners conflict across projects', () => {
    let logSpy: ReturnType<typeof vi.spyOn>;

    const written = async (expected: number): Promise<Written[]> => {
        await vi.waitFor(() =>
            expect(
                logSpy.mock.calls.filter(
                    ([entry]: unknown[]) =>
                        (entry as Written).level === 'audit',
                ),
            ).toHaveLength(expected),
        );
        await new Promise((resolve) => {
            setTimeout(resolve, 20);
        });
        return logSpy.mock.calls
            .map(([entry]: unknown[]) => entry as Written)
            .filter((entry: Written) => entry.level === 'audit');
    };

    const relationsById = (events: Written[]) =>
        Object.fromEntries(
            events.flatMap((event) =>
                event.resource.metadata.resources.map(({ savedChartUuid }) => [
                    savedChartUuid,
                    event.organizationRelation,
                ]),
            ),
        );

    const coveredIds = (events: Written[]) =>
        events
            .flatMap((event) =>
                event.resource.metadata.resources.map(
                    ({ savedChartUuid }) => savedChartUuid,
                ),
            )
            .sort();

    beforeEach(() => {
        logSpy = vi
            .spyOn(winstonLogger, 'log')
            .mockImplementation(() => winstonLogger);
        vi.spyOn(winstonLogger, 'isLevelEnabled').mockReturnValue(true);
        registerAuditProjectOrganizationLookup(
            async (projectUuid) =>
                STORED_PROJECT_OWNERS[projectUuid.toLowerCase()],
        );
    });

    afterEach(() => {
        registerAuditProjectOrganizationLookup(undefined);
        vi.restoreAllMocks();
    });

    it.each(
        permutations([C1, C2, C3]).map((order) => [
            order.map(({ id }) => id).join(','),
            order,
        ]),
    )(
        'keeps C2 unknown, C1 same and C3 different in order %s',
        async (_order, charts) => {
            wrapper().canBulk('view', subjects(charts), provenance(charts));
            const events = await written(3);

            expect(relationsById(events)).toEqual({
                c1: 'same',
                c2: 'unknown',
                c3: 'different',
            });
            expect(coveredIds(events)).toEqual(['c1', 'c2', 'c3']);
            const c2 = events.find((event) =>
                event.resource.metadata.resources.some(
                    ({ savedChartUuid }) => savedChartUuid === 'c2',
                ),
            );
            expect(c2?.resource).toMatchObject({
                projectUuid: PROJECT_P,
                projectOrganizationUuid: ORG_A,
                storedOwnerOrganizationUuid: ORG_B,
            });
        },
    );

    it('keeps the same answer when the stated owners differ only in case', async () => {
        const charts = [
            { ...C3, storedOwner: ORG_B.toUpperCase() },
            { ...C1, storedOwner: ORG_A.toUpperCase() },
            C2,
        ];
        wrapper().canBulk('view', subjects(charts), provenance(charts));
        const events = await written(3);

        expect(relationsById(events)).toEqual({
            c1: 'same',
            c2: 'unknown',
            c3: 'different',
        });
    });

    it('takes the project owner for a chart with no stated owner', async () => {
        const charts = [C1, { ...C2, storedOwner: undefined }, C3];
        wrapper().canBulk('view', subjects(charts), provenance(charts));
        const events = await written(3);

        expect(relationsById(events)).toEqual({
            c1: 'same',
            c2: 'same',
            c3: 'different',
        });
    });

    it('keeps resources that share a project and a stated owner in one event', async () => {
        const C4: Chart = {
            id: 'c4',
            projectUuid: PROJECT_P,
            storedOwner: ORG_B,
        };
        const charts = [C2, C4, C1];
        wrapper().canBulk('view', subjects(charts), provenance(charts));
        const events = await written(2);

        expect(events).toHaveLength(2);
        expect(relationsById(events)).toEqual({
            c1: 'same',
            c2: 'unknown',
            c4: 'unknown',
        });
    });

    it('keeps one event per spelling of a project, so neither loses its project owner', async () => {
        const C5: Chart = {
            id: 'c5',
            projectUuid: PROJECT_P.toUpperCase(),
            storedOwner: ORG_B,
        };
        const charts = [C2, C5];
        wrapper().canBulk('view', subjects(charts), provenance(charts));
        const events = await written(2);

        expect(relationsById(events)).toEqual({ c2: 'unknown', c5: 'unknown' });
        events.forEach((event) =>
            expect(event.resource.projectOrganizationUuid).toBe(ORG_A),
        );
    });

    it('groups legacy checks with no stated owners exactly as before', async () => {
        const charts = [C1, C2, C3];
        wrapper().canBulk('view', subjects(charts));
        const events = await written(1);

        expect(events).toHaveLength(1);
        expect(coveredIds(events)).toEqual(['c1', 'c2', 'c3']);
        expect(events[0].resource.projectUuid).toBeUndefined();
        expect(events[0].resource.storedOwnerOrganizationUuid).toBeUndefined();
    });

    it.each([true, false])(
        'returns the same decisions in every order (audit enabled: %s)',
        (auditEnabled) => {
            permutations([C1, C2, C3]).forEach((charts) =>
                expect(
                    wrapper(auditEnabled).canBulk(
                        'view',
                        subjects(charts),
                        provenance(charts),
                    ),
                ).toEqual(
                    wrapper(auditEnabled).canBulk('view', subjects(charts)),
                ),
            );
        },
    );
});
