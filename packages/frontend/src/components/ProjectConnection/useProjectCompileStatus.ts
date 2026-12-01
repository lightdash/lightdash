import { useProjectCompileLogs } from '../../hooks/useProjectCompileLogs';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import { compileStatusFor, type CompileStatus } from './compileStatus';

export const useProjectCompileStatus = (projectUuid: string): CompileStatus => {
    const { activeJob } = useActiveJob();
    const { data, isInitialLoading } = useProjectCompileLogs({
        projectUuid,
        paginateArgs: { page: 1, pageSize: 1 },
        sortBy: 'created_at',
        sortDirection: 'desc',
    });
    return compileStatusFor({
        projectUuid,
        activeJob,
        latestLog: data?.pages[0]?.data[0],
        isLoadingLogs: isInitialLoading,
    });
};
