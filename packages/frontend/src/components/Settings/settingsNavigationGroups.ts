import { matchPath } from 'react-router';
import { type SettingsNavigationItem } from '../../hooks/settings/types';

const isOnPath = (path: string, pathname: string) =>
    !!matchPath({ path, end: false }, pathname);

// A group is on the path when its own route matches or when any entry inside
// it does, because a group can hold pages that live outside its route.
export const groupsOnPathOf = (
    items: SettingsNavigationItem[],
    pathname: string,
): string[] =>
    items.flatMap((item) => {
        if (item.children.length === 0) return [];
        const inner = groupsOnPathOf(item.children, pathname);
        const holdsCurrentPage =
            isOnPath(item.to, pathname) ||
            inner.length > 0 ||
            item.children.some((child) => isOnPath(child.to, pathname));
        return holdsCurrentPage ? [item.to, ...inner] : inner;
    });
