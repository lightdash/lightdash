import { matchPath } from 'react-router';
import { type SettingsNavigationItem } from '../../hooks/settings/types';

const isOnPath = (path: string, pathname: string) =>
    !!matchPath({ path, end: false }, pathname);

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
