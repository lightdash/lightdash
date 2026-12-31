import { subject } from '@casl/ability';
import { ActionIcon, Group, Text, Tooltip } from '@mantine/core';
import { IconCode, IconPlus } from '@tabler/icons-react';
import { memo, useCallback, useMemo, type FC } from 'react';
import {
    explorerActions,
    selectAdditionalMetrics,
    selectCustomDimensions,
    selectTableName,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../../../features/explorer/store';
import {
    NOT_ON_LIVE_SOURCES,
    useIsNotNativeOnLiveSource,
} from '../../../../../features/liveSources/apiSourceExplore';
import { useMergeSafe } from '../../../../../features/mergeQuery/context/useMerge';
import { useProjectUuid } from '../../../../../hooks/useProjectUuid';
import useApp from '../../../../../providers/App/useApp';
import useTracking from '../../../../../providers/Tracking/useTracking';
import { EventName } from '../../../../../types/Events';
import MantineIcon from '../../../../common/MantineIcon';
import DocumentationHelpButton from '../../../../DocumentationHelpButton';
import { getCustomDimensionsForWriteBack } from '../../../WriteBackModal/writeBackSupport';
import { useCustomMetricSourceId } from '../../CustomMetricSourceContext';
import AddCustomMetricButton from './AddCustomMetricButton';
import { TreeSection, type SectionHeaderItem } from './types';

interface VirtualSectionHeaderProps {
    item: SectionHeaderItem;
}

/**
 * Renders a section header (Dimensions, Metrics, etc.) in the virtualized tree
 */

const VirtualSectionHeaderComponent: FC<VirtualSectionHeaderProps> = ({
    item,
}) => {
    const { label, color, depth, tableName, treeSection, helpButton } =
        item.data;
    const projectUuid = useProjectUuid();
    const { user } = useApp();
    const { track } = useTracking();
    const dispatch = useExplorerDispatch();

    // Get all custom metrics and dimensions for write-back
    const explorerAdditionalMetrics = useExplorerSelector(
        selectAdditionalMetrics,
    );
    const explorerCustomDimensions = useExplorerSelector(
        selectCustomDimensions,
    );
    const explorerTableName = useExplorerSelector(selectTableName);
    const mergeSourceId = useCustomMetricSourceId();
    const mergeSource = useMergeSafe()?.additionalSources.find(
        ({ id }) => id === mergeSourceId,
    );
    const additionalMetrics = mergeSourceId
        ? mergeSource?.additionalMetrics
        : explorerAdditionalMetrics;
    const allCustomDimensions = mergeSourceId
        ? mergeSource?.customDimensions
        : explorerCustomDimensions;
    // This button adds custom SQL dimensions, which only a live source
    // whose API runs them can take; bins run on Reports sources too
    const isCustomDimensionRefused = useIsNotNativeOnLiveSource(
        mergeSourceId
            ? (mergeSource?.exploreName ?? undefined)
            : explorerTableName,
        'customDimensions',
    );

    // Write-back requires a base dimension column to attach the metric to in YAML
    const allAdditionalMetrics = useMemo(
        () => additionalMetrics?.filter((metric) => metric.baseDimensionName),
        [additionalMetrics],
    );

    const canManageCustomFields = user.data?.ability?.can(
        'manage',
        subject('CustomFields', {
            organizationUuid: user.data.organizationUuid,
            projectUuid,
        }),
    );

    const customDimensionsToWriteBack = useMemo(
        () =>
            getCustomDimensionsForWriteBack(
                allCustomDimensions,
                !!canManageCustomFields,
            ),
        [allCustomDimensions, canManageCustomFields],
    );

    const handleAddCustomDimension = useCallback(() => {
        dispatch(
            explorerActions.toggleCustomDimensionModal({
                isEditing: false,
                table: tableName,
                item: undefined,
                mergeSourceId,
            }),
        );
    }, [dispatch, mergeSourceId, tableName]);

    const handleWriteBackCustomMetrics = useCallback(() => {
        if (projectUuid && user.data?.organizationUuid) {
            track({
                name: EventName.WRITE_BACK_FROM_CUSTOM_METRIC_HEADER_CLICKED,
                properties: {
                    userId: user.data.userUuid,
                    projectId: projectUuid,
                    organizationId: user.data.organizationUuid,
                    customMetricsCount: allAdditionalMetrics?.length || 0,
                    customDimensionsCount: 0,
                },
            });
        }
        dispatch(
            explorerActions.toggleWriteBackModal({
                items: allAdditionalMetrics,
            }),
        );
    }, [projectUuid, user.data, allAdditionalMetrics, dispatch, track]);

    const handleWriteBackCustomDimensions = useCallback(() => {
        if (projectUuid && user.data?.organizationUuid) {
            track({
                name: EventName.WRITE_BACK_FROM_CUSTOM_DIMENSION_HEADER_CLICKED,
                properties: {
                    userId: user.data.userUuid,
                    projectId: projectUuid,
                    organizationId: user.data.organizationUuid,
                    customMetricsCount: 0,
                    customDimensionsCount:
                        customDimensionsToWriteBack?.length || 0,
                },
            });
        }
        dispatch(
            explorerActions.toggleWriteBackModal({
                items: customDimensionsToWriteBack || [],
            }),
        );
    }, [projectUuid, user.data, customDimensionsToWriteBack, dispatch, track]);

    // Aligns the label with the icons of the fields it heads
    const pl = useMemo(() => `${8 + (depth ?? 0) * 12}px`, [depth]);

    const showAddButton =
        treeSection === TreeSection.Dimensions && canManageCustomFields;

    const showWriteBackCustomMetrics =
        treeSection === TreeSection.CustomMetrics &&
        allAdditionalMetrics &&
        allAdditionalMetrics.length > 0;

    const showWriteBackCustomDimensions =
        treeSection === TreeSection.CustomDimensions &&
        customDimensionsToWriteBack.length > 0;

    return (
        <Group
            h={30}
            pt={6}
            pl={pl}
            pr={2}
            justify="space-between"
            wrap="nowrap"
        >
            <Group gap="xs">
                <Text fz={13} fw={600} c={color}>
                    {label}
                </Text>
                {helpButton && (
                    <DocumentationHelpButton
                        href={helpButton.href}
                        tooltipProps={{
                            label: helpButton.tooltipText,
                            multiline: true,
                        }}
                    />
                )}
            </Group>

            <Group gap="xs">
                {showAddButton && (
                    <Tooltip
                        label={
                            isCustomDimensionRefused
                                ? NOT_ON_LIVE_SOURCES
                                : 'Add a custom dimension with SQL'
                        }
                        position="left"
                    >
                        <ActionIcon
                            size="sm"
                            c="dimmed"
                            aria-label="Add custom dimension"
                            // data-disabled keeps the tooltip working
                            data-disabled={
                                isCustomDimensionRefused || undefined
                            }
                            onClick={
                                isCustomDimensionRefused
                                    ? undefined
                                    : handleAddCustomDimension
                            }
                            data-testid="VirtualSectionHeader/AddCustomDimensionButton"
                            // Anchor for scope walkthroughs (data-tour-via)
                            data-tour-anchor="add-custom-dimension"
                            data-tour-hint="Add a custom dimension"
                        >
                            <MantineIcon icon={IconPlus} />
                        </ActionIcon>
                    </Tooltip>
                )}

                {treeSection === TreeSection.Metrics && (
                    <AddCustomMetricButton tableName={tableName} />
                )}

                {showWriteBackCustomMetrics && (
                    <Tooltip label="Write back custom metrics">
                        <ActionIcon
                            onClick={handleWriteBackCustomMetrics}
                            data-testid="VirtualSectionHeader/WriteBackCustomMetricsButton"
                        >
                            <MantineIcon icon={IconCode} />
                        </ActionIcon>
                    </Tooltip>
                )}

                {showWriteBackCustomDimensions && (
                    <Tooltip label="Write back custom dimensions">
                        <ActionIcon
                            onClick={handleWriteBackCustomDimensions}
                            data-testid="VirtualSectionHeader/WriteBackCustomDimensionsButton"
                        >
                            <MantineIcon icon={IconCode} />
                        </ActionIcon>
                    </Tooltip>
                )}
            </Group>
        </Group>
    );
};

const VirtualSectionHeader = memo(VirtualSectionHeaderComponent);
VirtualSectionHeader.displayName = 'VirtualSectionHeader';

export default VirtualSectionHeader;
