import { IconDatabase } from '@tabler/icons-react';
import { describe, expect, it } from 'vitest';
import { type SettingsNavigationItem } from '../../hooks/settings/types';
import { groupsOnPathOf } from './settingsNavigationGroups';

const leaf = (to: string): SettingsNavigationItem => ({
    label: to,
    to,
    icon: IconDatabase,
    keywords: [],
    children: [],
    exact: true,
});

const base = '/generalSettings/projectManagement/project';
const items: SettingsNavigationItem[] = [
    {
        ...leaf(`${base}/dataConnections`),
        children: [
            leaf(`${base}/dataConnections/warehouse`),
            leaf(`${base}/tablesConfiguration`),
            leaf(`${base}/pullRequests`),
        ],
    },
    leaf(`${base}/parameters`),
];

describe('groupsOnPathOf', () => {
    it('opens a group for a page under its route', () => {
        expect(
            groupsOnPathOf(items, `${base}/dataConnections/warehouse`),
        ).toEqual([`${base}/dataConnections`]);
    });

    it('opens a group for a page it holds outside its route', () => {
        expect(groupsOnPathOf(items, `${base}/tablesConfiguration`)).toEqual([
            `${base}/dataConnections`,
        ]);
        expect(groupsOnPathOf(items, `${base}/pullRequests`)).toEqual([
            `${base}/dataConnections`,
        ]);
    });

    it('opens no group for a page outside every group', () => {
        expect(groupsOnPathOf(items, `${base}/parameters`)).toEqual([]);
    });
});
