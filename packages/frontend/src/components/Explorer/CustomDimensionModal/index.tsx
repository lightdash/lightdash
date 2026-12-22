import { isCustomBinDimension, isDimension } from '@lightdash/common';
import { memo } from 'react';
import { useExplorerSelector } from '../../../features/explorer/store';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { useCannotAuthorCustomSql } from '../../../hooks/user/useCannotAuthorCustomSql';
import { CustomBinDimensionModal } from './CustomBinDimensionModal';
import { CustomSqlDimensionModal } from './CustomSqlDimensionModal';
import { useCustomDimensionTarget } from './useCustomDimensionTarget';

export const CustomDimensionModal = memo(() => {
    const { isOpen, isEditing, table, item, mergeSourceId } =
        useExplorerSelector((state) => state.explorer.modals.customDimension);
    const target = useCustomDimensionTarget(mergeSourceId);
    const projectUuid = useProjectUuid();
    const cannotAuthorCustomSql = useCannotAuthorCustomSql(projectUuid);

    if (!isOpen || !target) {
        return null;
    }

    if (isDimension(item) || isCustomBinDimension(item)) {
        return (
            <CustomBinDimensionModal
                isEditing={!!isEditing}
                item={item}
                target={target}
            />
        );
    }

    if (cannotAuthorCustomSql) {
        return null;
    }

    if (!isEditing && table) {
        return (
            <CustomSqlDimensionModal
                isEditing={!!isEditing}
                table={table}
                item={item}
                target={target}
            />
        );
    }

    if (isEditing && item) {
        return (
            <CustomSqlDimensionModal
                isEditing={isEditing}
                table={item.table}
                item={item}
                target={target}
            />
        );
    }

    return null;
});
