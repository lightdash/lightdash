import { describe, expect, it } from 'vitest';
import { getAgentSettingsSections } from './agentSettingsSections';

const ids = (sections: ReturnType<typeof getAgentSettingsSections>) =>
    sections.map((section) => section.id);

describe('getAgentSettingsSections', () => {
    it('lists the danger zone only for an existing agent someone can manage', () => {
        expect(ids(getAgentSettingsSections('edit'))).toContain('danger-zone');
        expect(ids(getAgentSettingsSections('create'))).not.toContain(
            'danger-zone',
        );
        expect(ids(getAgentSettingsSections('edit', true))).toEqual([
            'identity',
            'behaviour',
            'knowledge-and-data',
            'capabilities',
            'access-and-privacy',
            'connections',
        ]);
    });
});
