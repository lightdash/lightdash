import {
    ContentReviewContentType,
    ContentReviewRequestType,
    ResourceViewItemType,
    type SpaceSummary,
} from '@lightdash/common';
import { Button, Group, Stack, Text, Textarea } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconArrowRight, IconCircleCheck, IconSend } from '@tabler/icons-react';
import { useMemo, useState, type FC } from 'react';
import { SpaceIcon } from '../../../../components/common/ContentIcons';
import MantineIcon from '../../../../components/common/MantineIcon';
import MantineModal from '../../../../components/common/MantineModal';
import { ContentIcon } from '../../../../components/common/ResourceIcon';
import SpaceSelector from '../../../../components/common/SpaceSelector/SpaceSelector';
import {
    usePersonalSpace,
    useSpaceSummaries,
} from '../../../../hooks/useSpaces';
import { useCreateContentReviewRequest } from '../hooks/useContentReviewRequests';
import { useSimilarContent } from '../hooks/useSimilarContent';
import {
    getContentTypeColor,
    getContentTypeIcon,
    getContentTypeNoun,
    getPersonalSpaceTreeUuids,
} from '../utils';
import classes from './RequestReviewModal.module.css';
import SimilarContentPanel from './SimilarContentPanel';

type Props = {
    projectUuid: string;
    contentType: ContentReviewContentType;
    contentUuid: string;
    contentName: string;
    // Promotions pick a target space first; in-place requests only need a note
    requestType: ContentReviewRequestType;
    opened: boolean;
    onClose: () => void;
};

type Step = 'space' | 'note';

type TargetSpaceOption = Pick<
    SpaceSummary,
    'uuid' | 'name' | 'parentSpaceUuid'
>;

// Personal spaces, the folder that holds them, and anything nested under
// either are never review targets
const getTargetSpaces = <T extends TargetSpaceOption>(
    spaces: T[],
    personalSpaceUuid: string | undefined,
): T[] => {
    const personalSpaceUuids = getPersonalSpaceTreeUuids(
        spaces,
        personalSpaceUuid,
    );
    return spaces.filter((space) => !personalSpaceUuids.has(space.uuid));
};

const RequestReviewModal: FC<Props> = ({
    projectUuid,
    contentType,
    contentUuid,
    contentName,
    requestType,
    opened,
    onClose,
}) => {
    const isPromote = requestType === ContentReviewRequestType.PROMOTE;
    const firstStep: Step = isPromote ? 'space' : 'note';
    const [step, setStep] = useState<Step>(firstStep);
    const { data: personalSpace } = usePersonalSpace(projectUuid, {
        enabled: opened && isPromote,
    });
    const { data: spaces = [], isInitialLoading: isLoadingSpaces } =
        useSpaceSummaries(projectUuid, true, { enabled: opened && isPromote });
    const targetSpaces = useMemo(
        () => getTargetSpaces(spaces, personalSpace?.uuid),
        [personalSpace?.uuid, spaces],
    );
    const { mutateAsync: createRequest, isLoading: isSubmitting } =
        useCreateContentReviewRequest(projectUuid);
    const { data: similarContent = [], isInitialLoading: isCheckingSimilar } =
        useSimilarContent(
            projectUuid,
            { contentType, name: contentName, excludeContentUuid: contentUuid },
            opened,
        );

    const form = useForm<{ targetSpaceUuid: string | null; note: string }>({
        initialValues: { targetSpaceUuid: null, note: '' },
    });
    const targetSpace = targetSpaces.find(
        (space) => space.uuid === form.values.targetSpaceUuid,
    );
    const hasTarget = !isPromote || form.values.targetSpaceUuid !== null;

    const handleClose = () => {
        form.reset();
        setStep(firstStep);
        onClose();
    };

    const handleSubmit = form.onSubmit(async (values) => {
        const targetSpaceUuid = isPromote ? values.targetSpaceUuid : null;
        if (isPromote && targetSpaceUuid === null) return;
        const note = values.note.trim();
        await createRequest({
            contentType,
            contentUuid,
            ...(targetSpaceUuid === null ? {} : { targetSpaceUuid }),
            note: note.length > 0 ? note : null,
            similarContent,
        });
        handleClose();
    });

    const typeLabel = getContentTypeNoun(contentType);
    const isSpaceStep = step === 'space';
    const subtitle = isPromote
        ? isSpaceStep
            ? 'Step 1 of 2. Where it belongs'
            : 'Step 2 of 2. Why it belongs there'
        : 'Why it should be verified';

    return (
        <MantineModal
            title="Request review"
            subtitle={subtitle}
            opened={opened}
            onClose={handleClose}
            icon={IconSend}
            size="lg"
            leftActions={
                isPromote && !isSpaceStep ? (
                    <Button variant="subtle" onClick={() => setStep('space')}>
                        Back
                    </Button>
                ) : null
            }
            actions={
                isSpaceStep ? (
                    <Button
                        type="button"
                        disabled={!hasTarget}
                        onClick={(event) => {
                            event.preventDefault();
                            setStep('note');
                        }}
                    >
                        Continue
                    </Button>
                ) : (
                    <Button
                        type="submit"
                        form="request-review-form"
                        loading={isSubmitting}
                        disabled={!hasTarget}
                    >
                        Request review
                    </Button>
                )
            }
        >
            <form id="request-review-form" onSubmit={handleSubmit}>
                {isSpaceStep ? (
                    <Stack gap="md">
                        <Text fz="sm" c="dimmed">
                            The people who can edit the space you pick will
                            review this {typeLabel} and move it there when they
                            approve.
                        </Text>
                        <SpaceSelector
                            projectUuid={projectUuid}
                            selectedSpaceUuid={form.values.targetSpaceUuid}
                            spaces={targetSpaces}
                            isLoading={isLoadingSpaces}
                            itemType={
                                contentType ===
                                ContentReviewContentType.DASHBOARD
                                    ? ResourceViewItemType.DASHBOARD
                                    : ResourceViewItemType.CHART
                            }
                            onSelectSpace={(spaceUuid) =>
                                form.setFieldValue('targetSpaceUuid', spaceUuid)
                            }
                        />
                    </Stack>
                ) : (
                    <Stack gap="md">
                        {!isPromote && (
                            <Text fz="sm" c="dimmed">
                                The people who can edit this {typeLabel}&apos;s
                                space will review it and verify it where it is
                                when they approve. Nothing moves.
                            </Text>
                        )}
                        <Group
                            gap="sm"
                            wrap="nowrap"
                            className={classes.summary}
                        >
                            <ContentIcon
                                icon={getContentTypeIcon(contentType)}
                                color={getContentTypeColor(contentType)}
                                size="lg"
                            />
                            <Text fz="sm" fw={500} lineClamp={1}>
                                {contentName}
                            </Text>
                            <MantineIcon icon={IconArrowRight} color="dimmed" />
                            <Group gap={4} wrap="nowrap" flex="0 0 auto">
                                <MantineIcon
                                    icon={
                                        isPromote ? SpaceIcon : IconCircleCheck
                                    }
                                    color="dimmed"
                                />
                                <Text fz="sm" fw={500}>
                                    {isPromote
                                        ? (targetSpace?.name ?? 'Shared space')
                                        : 'Verified in place'}
                                </Text>
                            </Group>
                        </Group>
                        {isCheckingSimilar && (
                            <Text size="xs" c="dimmed" role="status">
                                Checking for related content…
                            </Text>
                        )}
                        <SimilarContentPanel
                            projectUuid={projectUuid}
                            contentType={contentType}
                            contentUuid={contentUuid}
                            items={similarContent}
                        />
                        <Textarea
                            label="Note for reviewers"
                            description={
                                similarContent.length > 0
                                    ? 'What does yours add that the existing content does not?'
                                    : 'What does it show, and who is it for?'
                            }
                            autosize
                            minRows={3}
                            maxRows={6}
                            data-autofocus
                            {...form.getInputProps('note')}
                        />
                    </Stack>
                )}
            </form>
        </MantineModal>
    );
};

export default RequestReviewModal;
