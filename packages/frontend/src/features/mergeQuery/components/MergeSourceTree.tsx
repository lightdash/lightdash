import {
    ExploreType,
    getTotalFilterRules,
    type SummaryExplore,
} from '@lightdash/common';
import { Box, Button, Stack } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import {
    useCallback,
    useMemo,
    type Dispatch,
    type FC,
    type SetStateAction,
} from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import BasePanel from '../../../components/Explorer/ExploreSideBar/BasePanel';
import ExploreTree from '../../../components/Explorer/ExploreTree';
import { type FieldFilterTarget } from '../../../components/Explorer/ExploreTree/FieldFilterTargetContext';
import LoadingSkeleton from '../../../components/Explorer/ExploreTree/LoadingSkeleton';
import { type SelectedField } from '../../../components/Explorer/ExploreTree/SelectedFieldsSection';
import { ItemDetailProvider } from '../../../components/Explorer/ExploreTree/TableTree/ItemDetailProvider';
import { useExplore } from '../../../hooks/useExplore';
import { useMerge } from '../context/useMerge';
import { useMergeSourceFilter } from '../hooks/useMergeSourceFilter';
import { useMergeSourceNames } from '../hooks/useMergeSourceNames';
import classes from './MergeSourceTree.module.css';

/** Field picker for a source owned by the merge editor. */
export const MergeSourceTree: FC<{
    sourceId: string;
    isChoosingExplore: boolean;
    setIsChoosingExplore: Dispatch<SetStateAction<boolean>>;
    selectedFields: SelectedField[];
    hideSelectedFields?: boolean;
}> = ({
    sourceId,
    isChoosingExplore,
    setIsChoosingExplore,
    selectedFields,
    hideSelectedFields = false,
}) => {
    const merge = useMerge();
    const { nameByHandle } = useMergeSourceNames();
    const source = merge.additionalSources.find(({ id }) => id === sourceId);
    const { data: explore, isInitialLoading } = useExplore(
        source?.exploreName ?? undefined,
    );

    const selection = useMemo(
        () => ({
            activeFields: new Set([
                ...(source?.dimensions ?? []),
                ...(source?.metrics ?? []),
            ]),
            customDimensions: source?.customDimensions ?? [],
            additionalMetrics: source?.additionalMetrics ?? [],
            selectedDimensions: source?.dimensions ?? [],
        }),
        [
            source?.dimensions,
            source?.metrics,
            source?.customDimensions,
            source?.additionalMetrics,
        ],
    );
    const addSourceFilter = useMergeSourceFilter();
    const filterTarget = useMemo<FieldFilterTarget>(
        () => ({
            filteredFieldIds: new Set(
                getTotalFilterRules(source?.filters ?? {}).flatMap((rule) =>
                    'fieldId' in rule.target ? [rule.target.fieldId] : [],
                ),
            ),
            addFilter: (field) => addSourceFilter(sourceId, field),
        }),
        [addSourceFilter, source?.filters, sourceId],
    );
    const currentExploreName = source?.exploreName;
    // New merges cannot add an external source; a leg that already has one keeps it
    const hideOtherExternalSources = useCallback(
        (candidate: SummaryExplore) =>
            candidate.type === ExploreType.EXTERNAL_SOURCE &&
            candidate.name !== currentExploreName,
        [currentExploreName],
    );
    if (!source) return null;

    if (isChoosingExplore || !source.exploreName) {
        return (
            <Stack gap="xs" h="100%" mih={0}>
                {/* A source without a table has no fields to go back to */}
                {source.exploreName && (
                    <Button
                        variant="subtle"
                        size="compact-xs"
                        w="fit-content"
                        leftSection={
                            <MantineIcon icon={IconArrowLeft} size={13} />
                        }
                        onClick={() => setIsChoosingExplore(false)}
                    >
                        Back to fields
                    </Button>
                )}
                <Box className={classes.treeBody}>
                    <BasePanel
                        onExploreClick={(selectedExplore) => {
                            if (selectedExplore.name !== source.exploreName) {
                                merge.setSourceExplore(
                                    source.id,
                                    selectedExplore.name,
                                    nameByHandle,
                                );
                            }
                            setIsChoosingExplore(false);
                        }}
                        shouldHideExplore={hideOtherExternalSources}
                    />
                </Box>
            </Stack>
        );
    }

    return (
        <Stack gap="xs" h="100%" mih={0}>
            <Button
                variant="subtle"
                size="compact-xs"
                w="fit-content"
                leftSection={<MantineIcon icon={IconArrowLeft} size={13} />}
                onClick={() => setIsChoosingExplore(true)}
            >
                Change table
            </Button>

            {source.exploreName && isInitialLoading && <LoadingSkeleton />}

            {explore && (
                <Box className={classes.treeBody}>
                    <ItemDetailProvider>
                        <ExploreTree
                            explore={explore}
                            customMetricSourceId={source.id}
                            filterTarget={filterTarget}
                            selection={selection}
                            onSelectedFieldChange={(fieldId, isDimension) =>
                                merge.toggleSourceField(
                                    source.id,
                                    fieldId,
                                    isDimension,
                                )
                            }
                            selectedFieldsOverride={selectedFields}
                            hideSelectedFields={hideSelectedFields}
                        />
                    </ItemDetailProvider>
                </Box>
            )}
        </Stack>
    );
};
