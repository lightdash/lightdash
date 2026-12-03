import { useProject } from '../../../hooks/useProject';
import { useProjectUuid } from '../../../hooks/useProjectUuid';

/** The project's query timezone, used to resolve `today` and relative date defaults. */
export const useProjectQueryTimezone = (): string | undefined => {
    const projectUuid = useProjectUuid();
    const { data } = useProject(projectUuid);
    return data?.queryTimezone ?? undefined;
};

/** The project's query timezone once it is known, UTC for a project without one; undefined while it loads. */
export const useLoadedProjectQueryTimezone = (
    enabled: boolean,
): string | undefined => {
    const projectUuid = useProjectUuid();
    const { data, isInitialLoading } = useProject(
        enabled ? projectUuid : undefined,
    );
    return isInitialLoading ? undefined : (data?.queryTimezone ?? 'UTC');
};
