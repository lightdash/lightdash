import { subject } from '@casl/ability';
import {
    Accordion,
    Box,
    Button,
    Group,
    ScrollArea,
    Stack,
    Text,
    useMatches,
} from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import ErrorState from '../../../components/common/ErrorState';
import { GSheetsIcon } from '../../../components/common/GSheetsIcon';
import MantineIcon from '../../../components/common/MantineIcon';
import { type MantineModalProps } from '../../../components/common/MantineModal';
import SuboptimalState from '../../../components/common/SuboptimalState/SuboptimalState';
import useApp from '../../../providers/App/useApp';
import {
    type SchedulerSectionId,
    SCHEDULER_SECTIONS,
} from '../../scheduler/components/SchedulerForm/layout/navSections';
import classes from '../../scheduler/components/SchedulerForm/layout/SchedulerDeliveryModal.module.css';
import { SchedulerDeliveryNav } from '../../scheduler/components/SchedulerForm/layout/SchedulerDeliveryNav';
import { SchedulerDialog } from '../../scheduler/components/SchedulerForm/layout/SchedulerDialog';
import { NextRunsPreview } from '../../scheduler/components/SchedulerForm/layout/SchedulerNextRuns';
import { SchedulerPauseReason } from '../../scheduler/components/SchedulerPauseReason';
import { useSyncModalForm } from '../hooks/useSyncModalForm';
import { SyncModalAction } from '../providers/types';
import { useSyncModal } from '../providers/useSyncModal';
import { type SyncResource } from '../types';
import { SpreadsheetDestination } from './SpreadsheetDestination';
import { SyncChartFilterOverrides } from './SyncChartFilterOverrides';
import { SyncDestinationLink } from './SyncDestinationLink';
import { SyncModalForm } from './SyncModalForm';
import { SyncModalFormProvider } from './syncModalFormContext';

type Props = {
    resource: SyncResource;
} & Pick<MantineModalProps, 'opened' | 'onClose'>;

export const SyncModalCreateOrEdit: FC<Props> = ({
    resource,
    opened,
    onClose,
}) => {
    const { setAction } = useSyncModal();
    const { user } = useApp();
    const {
        form,
        savedScheduler,
        handleSubmit,
        handleSyncOnce,
        isSyncing,
        isLoading,
        isEditing,
        isLoadingSchedulerData,
        savedFilters,
        filtersWithUnmetRequirements,
        isSchedulerError,
        schedulerError,
    } = useSyncModalForm(resource);

    const [section, setSection] = useState<SchedulerSectionId>('setup');
    const compact = useMatches({ base: true, sm: false });

    if (isEditing && isLoadingSchedulerData) {
        return <SuboptimalState title="Loading Sync" loading />;
    }

    if (isEditing && isSchedulerError && schedulerError) {
        return <ErrorState error={schedulerError.error} />;
    }

    const chart = resource.type === 'chart' ? resource.chart : undefined;
    const canAdjustFilters =
        !!chart &&
        !!user.data?.ability.can(
            'manage',
            subject('Explore', {
                organizationUuid: chart.organizationUuid,
                projectUuid: chart.projectUuid,
            }),
        );
    const context = {
        projectUuid:
            resource.type === 'chart'
                ? resource.chart.projectUuid
                : resource.projectUuid,
        organizationUuid: user.data?.organizationUuid,
    };
    const userUuid = user.data?.userUuid;
    const canSyncOnce =
        user.data?.ability.can(
            'create',
            subject('ScheduledDeliveries', { ...context }),
        ) &&
        user.data.ability.can(
            'create',
            subject('GoogleSheets', { ...context }),
        );
    const valid = form.isValid();
    const formId = 'api-sync-form';
    const preview = (
        <Stack className={classes.preview}>
            <Stack p="md" gap="xs">
                <span className={classes.previewLabel}>Destination</span>
                <SyncDestinationLink {...form.values.options} />
                {form.values.options.gdriveId && (
                    <Text size="xs" c="dimmed">
                        {resource.type === 'app'
                            ? 'One tab per query'
                            : form.values.saveInNewTab
                              ? form.values.options.tabName
                              : 'First tab'}
                    </Text>
                )}
            </Stack>
            <NextRunsPreview
                cron={form.values.cron}
                timezone={form.values.timezone}
            />
        </Stack>
    );
    return (
        <SyncModalFormProvider form={form}>
            <SchedulerDialog
                opened={opened}
                onClose={onClose}
                title={
                    isEditing
                        ? 'Edit Google Sheets sync'
                        : 'New Google Sheets sync'
                }
                icon={GSheetsIcon}
                editing
            >
                <form
                    id={formId}
                    onSubmit={form.onSubmit(handleSubmit)}
                    className={classes.body}
                >
                    <SchedulerDeliveryNav
                        setupGroupLabel="Sync"
                        sections={['setup', 'data']}
                        active={section}
                        onSelect={setSection}
                    />
                    <ScrollArea className={classes.center} type="hover">
                        <div className={classes.centerInner}>
                            <Stack gap="lg">
                                <SchedulerPauseReason
                                    scheduler={savedScheduler}
                                />
                                <span className={classes.sectionTitle}>
                                    {SCHEDULER_SECTIONS[section].label}
                                </span>
                                <SyncModalForm
                                    setup={section === 'setup'}
                                    isApp={resource.type === 'app'}
                                    supportsFilters={
                                        resource.type !== 'sqlChart'
                                    }
                                />
                                <Box hidden={section !== 'setup'}>
                                    <SpreadsheetDestination
                                        projectUuid={
                                            resource.type === 'chart'
                                                ? resource.chart.projectUuid
                                                : resource.projectUuid
                                        }
                                        canCreate={
                                            !isEditing ||
                                            savedScheduler?.createdBy ===
                                                user.data?.userUuid
                                        }
                                    />
                                </Box>
                                {section === 'data' && chart && (
                                    <SyncChartFilterOverrides
                                        chart={chart}
                                        canAdjustFilters={canAdjustFilters}
                                        savedFilters={savedFilters}
                                        isEditing={isEditing}
                                        filtersWithUnmetRequirements={
                                            filtersWithUnmetRequirements
                                        }
                                    />
                                )}
                            </Stack>
                        </div>
                    </ScrollArea>
                    {compact ? (
                        <Accordion px="md" pb="md">
                            <Accordion.Item value="preview">
                                <Accordion.Control>
                                    Destination and next runs
                                </Accordion.Control>
                                <Accordion.Panel>{preview}</Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>
                    ) : (
                        preview
                    )}
                </form>
                <div className={classes.footer}>
                    <Button
                        variant="subtle"
                        onClick={() => setAction(SyncModalAction.VIEW)}
                    >
                        Cancel
                    </Button>
                    <Group gap="sm">
                        {canSyncOnce && userUuid && (
                            <Button
                                variant="default"
                                type="button"
                                leftSection={<MantineIcon icon={IconRefresh} />}
                                loading={isSyncing}
                                disabled={!valid || isLoading}
                                onClick={() => handleSyncOnce(userUuid)}
                            >
                                Sync once now
                            </Button>
                        )}
                        <Button
                            form={formId}
                            type="submit"
                            disabled={!valid || isSyncing}
                            loading={isLoading}
                        >
                            {isEditing ? 'Save changes' : 'Create sync'}
                        </Button>
                    </Group>
                </div>
            </SchedulerDialog>
        </SyncModalFormProvider>
    );
};
