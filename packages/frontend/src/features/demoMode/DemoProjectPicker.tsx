import { lazy, Suspense, useCallback, useState, type FC } from 'react';
import { useMatch } from 'react-router';
import useApp from '../../providers/App/useApp';
import { useIsDemoMode } from './useIsDemoMode';

// Kept out of the main bundle: only the public demo ever shows it
const DemoProjectPickerModal = lazy(() => import('./DemoProjectPickerModal'));

/** Demo mode refuses writes, so "already shown" lives in the browser. */
const SEEN_KEY = 'lightdash-demo-project-picker-seen';

const hasSeenPicker = (): boolean => {
    try {
        return window.sessionStorage.getItem(SEEN_KEY) !== null;
    } catch {
        // Storage blocked: showing it again beats never showing it
        return false;
    }
};

const markPickerSeen = () => {
    try {
        window.sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
        // Storage blocked
    }
};

/**
 * Public demo only: the first time a visitor reaches a project homepage in a
 * browser session, asks which project they'd like to explore. Renders nothing
 * and makes no request outside demo mode, when no projects are listed, on any
 * other page, or once it has been shown.
 */
export const DemoProjectPicker: FC = () => {
    const isDemoMode = useIsDemoMode();
    const { health } = useApp();
    // `demo` is missing while an older backend is still serving health
    const projectUuids = health.data?.demo?.projectPickerProjectUuids;
    const isHomepage = !!useMatch('/projects/:projectUuid/home');
    const [seenBeforeMount] = useState(hasSeenPicker);
    // Once shown it stays mounted, so leaving the homepage and coming back
    // can't open it a second time
    const [shown, setShown] = useState(false);
    const handleShown = useCallback(() => {
        markPickerSeen();
        setShown(true);
    }, []);

    if (!isDemoMode || !projectUuids?.length || seenBeforeMount) return null;
    if (!isHomepage && !shown) return null;

    return (
        <Suspense fallback={null}>
            <DemoProjectPickerModal
                projectUuids={projectUuids}
                onShown={handleShown}
            />
        </Suspense>
    );
};
