import { DndContext, DragOverlay } from '@dnd-kit/core';
import {
    type ParameterDefinitions,
    type ParametersValuesMap,
    type ParameterValue,
    type UiStringResolver,
} from '@lightdash/common';
import { Group, Skeleton } from '@mantine/core';
import { useCallback, useMemo, useState, type FC, type ReactNode } from 'react';
import {
    DraggableItem,
    DroppableArea,
} from '../../../components/common/DndHelpers';
import { useDndSensors } from '../../../hooks/useDndSensors';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import Parameter from './Parameter';

type Props = {
    isEditMode: boolean;
    parameterValues: ParametersValuesMap;
    onParameterChange: (key: string, value: ParameterValue | null) => void;
    onClearAll: () => void;
    parameters?: ParameterDefinitions;
    missingRequiredParameters?: string[];
    isLoading?: boolean;
    isError?: boolean;
    /** Separator element to render with the first parameter (so they wrap together) */
    separator?: ReactNode;
    triggerClassName?: string;
    dropdownClassName?: string;
    shadowedReservedNames?: string[];
    getUiString?: UiStringResolver;
};

export const Parameters: FC<Props> = ({
    isEditMode,
    parameterValues,
    onParameterChange,
    parameters,
    isLoading,
    missingRequiredParameters = [],
    separator,
    triggerClassName,
    dropdownClassName,
    shadowedReservedNames = [],
    getUiString,
}) => {
    const projectUuid = useProjectUuid();
    const [openPopoverId, setOpenPopoverId] = useState<string | undefined>();

    const handlePopoverOpen = useCallback((popoverId: string) => {
        setOpenPopoverId(popoverId);
    }, []);

    const handlePopoverClose = useCallback(() => {
        setOpenPopoverId(undefined);
    }, []);

    const dragSensors = useDndSensors();

    const sortedParamEntries = useMemo(
        () => Object.entries(parameters ?? {}),
        [parameters],
    );

    const orderedKeys = useMemo(
        () => sortedParamEntries.map(([key]) => key),
        [sortedParamEntries],
    );

    const handleDragStart = useCallback(() => {
        handlePopoverClose();
    }, [handlePopoverClose]);

    if (!parameters || Object.keys(parameters).length === 0) {
        return null;
    }

    if (isLoading) {
        return (
            <Group gap="xs">
                {separator}
                <Skeleton h={30} w={120} radius={100} />
                <Skeleton h={30} w={120} radius={100} />
            </Group>
        );
    }

    return (
        <DndContext sensors={dragSensors} onDragStart={handleDragStart}>
            {sortedParamEntries.map(([paramKey, parameter], index) => {
                const paramComponent = (
                    <DroppableArea
                        key={paramKey}
                        id={paramKey}
                        orderedKeys={orderedKeys}
                    >
                        <DraggableItem
                            id={paramKey}
                            disabled={!isEditMode || !!openPopoverId}
                        >
                            <Parameter
                                paramKey={paramKey}
                                parameter={parameter}
                                value={parameterValues[paramKey] ?? null}
                                parameterValues={parameterValues}
                                triggerClassName={triggerClassName}
                                dropdownClassName={dropdownClassName}
                                openPopoverId={openPopoverId}
                                onPopoverOpen={handlePopoverOpen}
                                onPopoverClose={handlePopoverClose}
                                onParameterChange={onParameterChange}
                                projectUuid={projectUuid}
                                isRequired={missingRequiredParameters.includes(
                                    paramKey,
                                )}
                                isEditMode={isEditMode}
                                isDraggable={isEditMode}
                                shadowedReservedNames={shadowedReservedNames}
                                getUiString={getUiString}
                            />
                        </DraggableItem>
                    </DroppableArea>
                );

                // Group separator with first parameter so they wrap together
                if (index === 0 && separator) {
                    return (
                        <Group key={paramKey} gap="xs" wrap="nowrap">
                            {separator}
                            {paramComponent}
                        </Group>
                    );
                }

                return paramComponent;
            })}
            <DragOverlay />
        </DndContext>
    );
};
