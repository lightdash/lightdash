import { Ability } from '@casl/ability';
import { type PossibleAbilities, type SessionUser } from '@lightdash/common';
import type { LightdashAnalytics } from '../analytics/LightdashAnalytics';
import { fromSession } from '../auth/account/account';
import { defaultSessionUser } from '../auth/account/account.mock';
import type { LightdashConfig } from '../config/parseConfig';
import type { ProjectModel } from '../models/ProjectModel/ProjectModel';
import type { ProjectParametersModel } from '../models/ProjectParametersModel';
import { ProjectParametersService } from './ProjectParametersService';

const projectUuid = 'project-uuid';
const rows = [
    { name: 'period', config: { label: 'Period', type: 'date_range' } },
    { name: 'region', config: { label: 'Region', options: ['EU'] } },
    { name: 'when', config: { label: 'When', type: 'date' } },
    { name: 'when.start', config: { label: 'When start' } },
];

const account = fromSession(
    {
        ...defaultSessionUser,
        ability: new Ability<PossibleAbilities>([
            { subject: 'Project', action: 'view' },
        ]),
    } as SessionUser,
    'session-cookie',
);

const find = vi.fn(async (_projectUuid: string, names?: string[]) =>
    names ? rows.filter(({ name }) => names.includes(name)) : rows,
);

const service = new ProjectParametersService({
    lightdashConfig: {} as LightdashConfig,
    analytics: {} as LightdashAnalytics,
    projectParametersModel: { find } as unknown as ProjectParametersModel,
    projectModel: {
        getSummary: async () => ({
            organizationUuid: defaultSessionUser.organizationUuid,
            name: 'Project',
        }),
    } as unknown as ProjectModel,
});

describe('findProjectParameters', () => {
    it('returns a date_range parameter for its .start and .end references', async () => {
        const result = await service.findProjectParameters(
            account,
            projectUuid,
            ['period.start', 'period.end', 'region'],
        );
        expect(result.map(({ name }) => name).sort()).toEqual([
            'period',
            'region',
        ]);
    });

    it('does not return a non-range parameter for a .start reference', async () => {
        const result = await service.findProjectParameters(
            account,
            projectUuid,
            ['when.start'],
        );
        expect(result.map(({ name }) => name)).toEqual(['when.start']);
    });
});
