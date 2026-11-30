import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFoldAppSidebar } from './appSidebarFold';
import { useAppSidebarCollapse } from './useAppSidebarCollapse';

const renderSidebarOnPage = (initiallyFolds: boolean) =>
    renderHook(
        ({ folds }: { folds: boolean }) => {
            useFoldAppSidebar(folds);
            return useAppSidebarCollapse();
        },
        { initialProps: { folds: initiallyFolds } },
    );

describe('useAppSidebarCollapse', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('shows the rail on a page with its own sidebar and the full sidebar again after leaving', () => {
        const { result, rerender } = renderSidebarOnPage(false);
        expect(result.current.isCollapsed).toBe(false);

        rerender({ folds: true });
        expect(result.current.isCollapsed).toBe(true);

        rerender({ folds: false });
        expect(result.current.isCollapsed).toBe(false);
    });

    it('keeps the rail after leaving when the person had collapsed the sidebar themselves', () => {
        const { result, rerender } = renderSidebarOnPage(false);
        act(() => result.current.setIsCollapsed(true));

        rerender({ folds: true });
        rerender({ folds: false });

        expect(result.current.isCollapsed).toBe(true);
    });

    it('lets the person open the sidebar on a folding page for that visit only', () => {
        const { result, rerender } = renderSidebarOnPage(true);

        act(() => result.current.setIsCollapsed(false));
        expect(result.current.isCollapsed).toBe(false);

        rerender({ folds: false });
        rerender({ folds: true });
        expect(result.current.isCollapsed).toBe(true);
    });

    it('does not turn a collapse made on a folding page into the person’s standing choice', () => {
        const { result, rerender } = renderSidebarOnPage(true);
        act(() => result.current.setIsCollapsed(false));
        act(() => result.current.setIsCollapsed(true));

        rerender({ folds: false });

        expect(result.current.isCollapsed).toBe(false);
    });
});
