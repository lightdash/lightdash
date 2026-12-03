import { type DbtProjectType } from '@lightdash/common';
import { useFormContext } from '../formContext';
import { useProjectFormContext } from '../useProjectFormContext';

export const useRequireSecrets = (type: DbtProjectType): boolean => {
    const { savedProject, isDbtSource } = useProjectFormContext();
    const form = useFormContext();
    const savedType = isDbtSource
        ? form.getInitialValues().dbt.type
        : savedProject?.dbtConnection.type;
    return savedType !== type;
};
