import {
    capitalize,
    convertCustomMetricToLightdash,
    getCustomDimensionWriteBackError,
    getErrorMessage,
    isCustomBinDimension,
    isCustomDimension,
    NotImplementedError,
    type AdditionalMetric,
    type CustomDimension,
} from '@lightdash/common';
import {
    Button,
    Checkbox,
    Group,
    List,
    Paper,
    Stack,
    Text,
    Tooltip,
} from '@mantine/core';
import { IconGitBranch } from '@tabler/icons-react';
import * as yaml from 'js-yaml';
import { memo, useMemo, useState } from 'react';
import {
    explorerActions,
    useExplorerDispatch,
    useExplorerSelector,
} from '../../../features/explorer/store';
import { selectTableName } from '../../../features/explorer/store/selectors';
import { useIndividualDbtSourceCompileEnabled } from '../../../hooks/useIndividualDbtSourceCompileEnabled';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import Callout from '../../common/Callout';
import CodeBlock from '../../common/CodeBlock/CodeBlock';
import CollapsableCard from '../../common/CollapsableCard/CollapsableCard';
import MantineModal from '../../common/MantineModal';
import { PolymorphicGroupButton } from '../../common/PolymorphicGroupButton';
import { CreatedPullRequestModalContent } from './CreatedPullRequestModalContent';
import {
    describeWriteBackSource,
    useCustomDimensionsWriteBackPreview,
    useCustomFieldWriteBackTarget,
    useWriteBackCustomDimensions,
    useWriteBackCustomMetrics,
    MIXED_SOURCES_MESSAGE,
    type CustomFieldWriteBackTarget,
} from './hooks';
import { convertToDbt, getItemId, getItemLabel, match } from './utils';
import classes from './WriteBackModal.module.css';
import { BIN_ORDERING_WRITE_BACK_WARNING } from './writeBackSupport';

const prDisabledMessage =
    'Pull requests can only be opened for GitHub, GitLab or Bitbucket Cloud connected projects';
const sourcePrDisabledMessage =
    'Pull requests can only be opened for sources in GitHub, GitLab or Bitbucket Cloud';

const getPrDisabledMessage = (target: CustomFieldWriteBackTarget) =>
    target.mixesSources
        ? MIXED_SOURCES_MESSAGE
        : target.source
          ? sourcePrDisabledMessage
          : prDisabledMessage;

const getRepositoryLabel = (target: CustomFieldWriteBackTarget) => {
    if (target.mixesSources) return 'the repository of one source';
    return target.source
        ? describeWriteBackSource(target.source)
        : "your project's git repository";
};
const texts = {
    customDimension: {
        name: 'custom dimension',
        baseName: 'dimension',
        prDisabled: prDisabledMessage,
    },
    customMetric: {
        name: 'custom metric',
        baseName: 'metric',
        prDisabled: prDisabledMessage,
    },
} as const;

const parseError = (
    error: unknown,
    type: 'customDimension' | 'customMetric',
): string => {
    const errorName = error instanceof Error ? error.name : 'unknown error';
    const errorTitle =
        error instanceof NotImplementedError
            ? `Unsupported ${texts[type].baseName} definition`
            : errorName;
    return `Error: ${errorTitle}\n${getErrorMessage(error)}`;
};

export const SingleItemModalContent = ({
    handleClose,
    item,
    projectUuid,
    exploreName,
}: {
    handleClose: () => void;
    projectUuid: string;
    item: CustomDimension | AdditionalMetric;
    exploreName?: string;
}) => {
    const type = match(
        item,
        () => 'customDimension' as const,
        () => 'customMetric' as const,
    );

    const {
        mutate: writeBackCustomDimension,
        data: writeBackCustomDimensionData,
        isLoading: writeBackCustomDimensionIsLoading,
    } = useWriteBackCustomDimensions(projectUuid, exploreName);
    const {
        mutate: writeBackCustomMetrics,
        data: writeBackCustomMetricsData,
        isLoading: writeBackCustomMetricsIsLoading,
    } = useWriteBackCustomMetrics(projectUuid!);

    const data = match(
        item,
        () => writeBackCustomDimensionData,
        () => writeBackCustomMetricsData,
    );

    const isLoading = match(
        item,
        () => writeBackCustomDimensionIsLoading,
        () => writeBackCustomMetricsIsLoading,
    );

    const [showDiff, setShowDiff] = useState(true);
    const writeBackTarget = useCustomFieldWriteBackTarget(
        projectUuid,
        exploreName,
        [item.table],
    );
    const supportsCustomFieldWriteBack = writeBackTarget.supportsWriteBack;
    const { isNative } = writeBackTarget;
    const writeBackError = isCustomDimension(item)
        ? getCustomDimensionWriteBackError(item)
        : null;
    const customDimensionsForPreview = useMemo(
        () =>
            isCustomDimension(item) && !writeBackError
                ? [item]
                : ([] as CustomDimension[]),
        [item, writeBackError],
    );
    const previewQuery = useCustomDimensionsWriteBackPreview(
        projectUuid,
        customDimensionsForPreview,
        exploreName,
    );
    const metricPreview = useMemo(() => {
        if (isCustomDimension(item)) return { code: '', error: null };
        try {
            const { key, value } = isNative
                ? {
                      key: item.name,
                      value: convertCustomMetricToLightdash(item),
                  }
                : convertToDbt(item);
            return { code: yaml.dump({ [key]: value }), error: null };
        } catch (e) {
            return { code: '', error: parseError(e, type) };
        }
    }, [item, type, isNative]);
    const previewError =
        writeBackError ??
        (previewQuery.error
            ? previewQuery.error.error.message
            : metricPreview.error);
    const previewCode = isCustomDimension(item)
        ? (previewQuery.data?.yaml ?? '')
        : metricPreview.code;

    if (data) {
        // Return a simple confirmation modal with the PR URL
        return (
            <CreatedPullRequestModalContent data={data} onClose={handleClose} />
        );
    }

    const disableErrorTooltip = supportsCustomFieldWriteBack && !previewError;

    const errorTooltipLabel =
        previewError || getPrDisabledMessage(writeBackTarget);

    const buttonDisabled =
        isLoading ||
        previewQuery.isInitialLoading ||
        writeBackTarget.isLoading ||
        !disableErrorTooltip;

    const itemLabel = getItemLabel(item);

    return (
        <MantineModal
            size="xl"
            opened={true}
            onClose={handleClose}
            title="Write back to project"
            icon={IconGitBranch}
            description={`Convert this ${texts[type].name} into a ${texts[type].baseName} in your project. This will create a new branch and open a pull request.`}
            actions={
                <Tooltip
                    label={errorTooltipLabel}
                    disabled={disableErrorTooltip}
                >
                    <div>
                        <Button
                            disabled={buttonDisabled}
                            size="xs"
                            onClick={() => {
                                if (!item) return;
                                match(
                                    item,
                                    (customDimension) =>
                                        writeBackCustomDimension([
                                            customDimension,
                                        ]),
                                    (customMetric) =>
                                        writeBackCustomMetrics([customMetric]),
                                );
                            }}
                        >
                            {isLoading
                                ? 'Creating pull request...'
                                : 'Open Pull Request'}
                        </Button>
                    </div>
                </Tooltip>
            }
        >
            <Stack>
                <Text fz="sm">
                    Create a pull request in{' '}
                    {getRepositoryLabel(writeBackTarget)} for the following{' '}
                    {texts[type].name}:
                </Text>
                <List spacing="xs" pl="xs">
                    <List.Item fz="xs" ff="monospace">
                        {itemLabel}
                    </List.Item>
                </List>
                {isCustomBinDimension(item) && !previewError ? (
                    <Callout variant="info">
                        {BIN_ORDERING_WRITE_BACK_WARNING}
                    </Callout>
                ) : null}
                {writeBackTarget.source && previewError ? (
                    <Callout variant="danger">{previewError}</Callout>
                ) : (
                    <CollapsableCard
                        isOpen={showDiff}
                        title={`Show ${texts[type].baseName} code`}
                        onToggle={() => setShowDiff(!showDiff)}
                    >
                        <Stack ml={36}>
                            <CodeBlock
                                code={
                                    previewError ||
                                    (previewQuery.isInitialLoading
                                        ? 'Generating warehouse-aware preview...'
                                        : previewCode)
                                }
                                language="yaml"
                                withLineNumbers
                            />
                        </Stack>
                    </CollapsableCard>
                )}
            </Stack>
        </MantineModal>
    );
};

const MultipleItemsModalContent = ({
    handleClose,
    items,
    projectUuid,
    exploreName,
}: {
    handleClose: () => void;
    projectUuid: string;
    items: CustomDimension[] | AdditionalMetric[];
    exploreName?: string;
}) => {
    const type = match(
        items[0]!,
        () => 'customDimension' as const,
        () => 'customMetric' as const,
    );

    const {
        mutate: writeBackCustomDimension,
        data: writeBackCustomDimensionData,
        isLoading: writeBackCustomDimensionIsLoading,
    } = useWriteBackCustomDimensions(projectUuid, exploreName);
    const {
        mutate: writeBackCustomMetrics,
        data: writeBackCustomMetricsData,
        isLoading: writeBackCustomMetricsIsLoading,
    } = useWriteBackCustomMetrics(projectUuid!);

    const data = match(
        items[0]!,
        () => writeBackCustomDimensionData,
        () => writeBackCustomMetricsData,
    );

    const isLoading = match(
        items[0]!,
        () => writeBackCustomDimensionIsLoading,
        () => writeBackCustomMetricsIsLoading,
    );

    const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);

    const selectedItems = useMemo(
        () => items.filter((item) => selectedItemIds.includes(getItemId(item))),
        [items, selectedItemIds],
    );

    const writeBackTarget = useCustomFieldWriteBackTarget(
        projectUuid,
        exploreName,
        (selectedItems.length > 0 ? selectedItems : items).map(
            (item) => item.table,
        ),
    );
    const supportsCustomFieldWriteBack = writeBackTarget.supportsWriteBack;
    const { isNative } = writeBackTarget;

    const selectedCustomDimensions = useMemo(
        () => selectedItems.filter(isCustomDimension) as CustomDimension[],
        [selectedItems],
    );
    const previewQuery = useCustomDimensionsWriteBackPreview(
        projectUuid,
        selectedCustomDimensions,
        exploreName,
    );
    const metricPreview = useMemo(() => {
        if (selectedItems.length === 0 || selectedCustomDimensions.length > 0)
            return { code: '', error: null };
        try {
            const code = yaml.dump(
                (selectedItems as AdditionalMetric[])
                    .map((item) => {
                        const { key, value } = isNative
                            ? {
                                  key: item.name,
                                  value: convertCustomMetricToLightdash(item),
                              }
                            : convertToDbt(item);
                        return { [key]: value };
                    })
                    .reduce((acc, curr) => ({ ...acc, ...curr }), {}),
            );
            return { code, error: null };
        } catch (e) {
            return { code: '', error: parseError(e, type) };
        }
    }, [selectedCustomDimensions.length, selectedItems, type, isNative]);
    const previewError = previewQuery.error
        ? previewQuery.error.error.message
        : metricPreview.error;
    const previewCode =
        selectedCustomDimensions.length > 0
            ? (previewQuery.data?.yaml ?? '')
            : metricPreview.code;

    if (data) {
        // Return a simple confirmation modal with the PR URL
        return (
            <CreatedPullRequestModalContent data={data} onClose={handleClose} />
        );
    }

    const disableErrorTooltip =
        supportsCustomFieldWriteBack &&
        selectedItemIds.length > 0 &&
        !previewError;

    const selectMessage = `Select ${texts[type].baseName}s to open a pull request`;
    const errorTooltipLabel = previewError
        ? previewError
        : selectedItemIds.length === 0 && writeBackTarget.mixesSources
          ? selectMessage
          : !supportsCustomFieldWriteBack
            ? getPrDisabledMessage(writeBackTarget)
            : selectMessage;

    const buttonDisabled =
        isLoading ||
        previewQuery.isInitialLoading ||
        writeBackTarget.isLoading ||
        !disableErrorTooltip ||
        selectedItemIds.length === 0;
    return (
        <MantineModal
            size="auto"
            opened={true}
            onClose={handleClose}
            title="Write back to project"
            icon={IconGitBranch}
            description={`Create a pull request in ${getRepositoryLabel(writeBackTarget)} for the following ${texts[type].baseName}s`}
            actions={
                <Tooltip
                    label={errorTooltipLabel}
                    disabled={disableErrorTooltip}
                >
                    <div>
                        <Button
                            disabled={buttonDisabled}
                            size="xs"
                            onClick={() => {
                                if (!items || selectedItems.length === 0)
                                    return;

                                match(
                                    items[0],
                                    () =>
                                        writeBackCustomDimension(
                                            selectedItems as CustomDimension[],
                                        ),
                                    () =>
                                        writeBackCustomMetrics(
                                            selectedItems as AdditionalMetric[],
                                        ),
                                );
                            }}
                        >
                            {isLoading
                                ? 'Creating pull request...'
                                : 'Open Pull Request'}
                        </Button>
                    </div>
                </Tooltip>
            }
        >
            <Group align="flex-start" h="305px">
                <Stack w="30%" h="100%">
                    <Text>
                        Available {texts[type].name}s ({selectedItemIds.length}{' '}
                        selected)
                    </Text>

                    <Stack h="100%" p="sm" className={classes.itemList}>
                        {items.map((item) => {
                            const itemId = getItemId(item);
                            const itemLabel = getItemLabel(item);
                            const itemWriteBackError = isCustomDimension(item)
                                ? getCustomDimensionWriteBackError(item)
                                : null;
                            return (
                                <Tooltip
                                    label={itemWriteBackError || itemLabel}
                                    key={itemId}
                                    position="right"
                                >
                                    <PolymorphicGroupButton
                                        wrap="nowrap"
                                        key={itemId}
                                        disabled={!!itemWriteBackError}
                                        onClick={() => {
                                            if (itemWriteBackError) return;
                                            setSelectedItemIds(
                                                !selectedItemIds.includes(
                                                    itemId,
                                                )
                                                    ? [
                                                          ...selectedItemIds,
                                                          itemId,
                                                      ]
                                                    : selectedItemIds.filter(
                                                          (name) =>
                                                              name !== itemId,
                                                      ),
                                            );
                                        }}
                                    >
                                        <Checkbox
                                            size="xs"
                                            disabled={!!itemWriteBackError}
                                            checked={selectedItemIds.includes(
                                                itemId,
                                            )}
                                        />
                                        <Text truncate="end">{itemLabel}</Text>
                                    </PolymorphicGroupButton>
                                </Tooltip>
                            );
                        })}
                    </Stack>
                </Stack>
                <Stack w="calc(70% - 18px)" h="100%">
                    <Text>
                        {capitalize(texts[type].baseName)} YAML to be created:
                    </Text>
                    {selectedCustomDimensions.some(isCustomBinDimension) ? (
                        <Callout variant="info">
                            {BIN_ORDERING_WRITE_BACK_WARNING}
                        </Callout>
                    ) : null}
                    {writeBackTarget.source && previewError ? (
                        <Callout variant="danger">{previewError}</Callout>
                    ) : (
                        <Paper h="100%" className={classes.previewPane}>
                            <CodeBlock
                                code={
                                    previewError ||
                                    (previewQuery.isInitialLoading
                                        ? 'Generating warehouse-aware preview...'
                                        : previewCode)
                                }
                                language="yaml"
                                withCopyButton={previewCode !== ''}
                            />
                        </Paper>
                    )}
                </Stack>
            </Group>
        </MantineModal>
    );
};

export const WriteBackModal = memo(() => {
    const { isOpen, items } = useExplorerSelector(
        (state) => state.explorer.modals.writeBack,
    );
    const dispatch = useExplorerDispatch();

    const projectUuid = useProjectUuid();
    const tableName = useExplorerSelector(selectTableName);
    const exploreName = useIndividualDbtSourceCompileEnabled()
        ? tableName
        : undefined;

    const toggleModal = () => dispatch(explorerActions.toggleWriteBackModal());

    if (!isOpen) {
        return null;
    }

    if (!items || items.length === 0) {
        console.error(new Error('No items to write back'));
        return null; // TODO: Add a modal to explain that no custom metrics or dimensions are defined
    }

    if (items && items.length === 1) {
        return (
            <SingleItemModalContent
                handleClose={toggleModal}
                item={items[0]}
                projectUuid={projectUuid!}
                exploreName={exploreName}
            />
        );
    }

    return (
        <MultipleItemsModalContent
            handleClose={toggleModal}
            projectUuid={projectUuid!}
            items={items}
            exploreName={exploreName}
        />
    );
});
