import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { useFiltersStartOfWeek } from '../../dashboardControls/useFiltersStartOfWeek';

/** The project's start of week, which a relative range's weeks count from; undefined in an embed. */
export const useProjectStartOfWeek = () =>
    useFiltersStartOfWeek(useProjectUuid());
