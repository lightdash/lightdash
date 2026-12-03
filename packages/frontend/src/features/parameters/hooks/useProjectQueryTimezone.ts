import { useProject } from '../../../hooks/useProject';
import { useProjectUuid } from '../../../hooks/useProjectUuid';

/** The project's query timezone, used to resolve `today` and relative date defaults. */
export const useProjectQueryTimezone = (): string | undefined => {
    const projectUuid = useProjectUuid();
    const { data } = useProject(projectUuid);
    return data?.queryTimezone ?? undefined;
};
