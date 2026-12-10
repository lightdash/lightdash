import {
    ContentReviewContentType,
    ContentReviewRequestType,
    ResourceViewItemType,
    type SpaceSummary,
} from '@lightdash/common';
import { Button, Group, Radio, Stack, Text, Textarea } from '@mantine/core';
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
    // The space the content sits in, never offered as a target
    spaceUuid: string;
    // Promotions pick a target space first; shared-space content is verified
    // in place unless the requester picks a space to move it into
    requestType: ContentReviewRequestType;
    opened: boolean;
    onClose: () => void;
};

type Step = 'space' | 'note';

type Destination = 'keep' | 'move';

type TargetSpaceOption = Pick<
    SpaceSummary,
    'uuid' | 'name' | 'parentSpaceUuid'
>;

// Personal spaces, the folder that holds them, anything nested under either,
// and the content's own space are never review targets
const getTargetSpaces = <T extends TargetSpaceOption>(
    spaces: T[],
    personalSpaceUuid: string | undefined,
    currentSpaceUuid: string,
): T[] => {
    const personalSpaceUuids = getPersonalSpaceTreeUuids(
        spaces,
        personalSpaceUuid,
    );
    return spaces.filter(
        (space) =>
            !personalSpaceUuids.has(space.uuid) &&
            space.uuid !== currentSpaceUuid,
    );
};

const RequestReviewModal: FC<Props> = ({
    projectUuid,
    contentType,
    contentUuid,
    contentName,
    spaceUuid,
    requestType,
    opened,
    onClose,
}) => {
    const isPromote = requestType === ContentReviewRequestType.PROMOTE;
    const firstStep: Step = isPromote ? 'space' : 'note';
    const [step, setStep] = useState<Step>(firstStep);
    const [destination, setDestination] = useState<Destination>('keep');
    const { data: personalSpace } = usePersonalSpace(projectUuid, {
        enabled: opened,
    });
    const { data: spaces = [], isInitialLoading: isLoadingSpaces } =
        useSpaceSummaries(projectUuid, true, { enabled: opened });
    const targetSpaces = useMemo(
        () => getTargetSpaces(spaces, personalSpace?.uuid, spaceUuid),
        [personalSpace?.uuid, spaceUuid, spaces],
    );
    const currentSpaceName = spaces.find(
        (space) => space.uuid === spaceUuid,
    )?.name;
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
    const movesContent = isPromote || destination === 'move';
    const targetSpace = targetSpaces.find(
        (space) => space.uuid === form.values.targetSpaceUuid,
    );
    const hasTarget = !movesContent || targetSpace !== undefined;

    const handleClose = () => {
        form.reset();
        setStep(firstStep);
        setDestination('keep');
        onClose();
    };

    const handleSubmit = form.onSubmit(async (values) => {
        const targetSpaceUuid = movesContent ? values.targetSpaceUuid : null;
        if (movesContent && targetSpaceUuid === null) return;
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
    const spaceSelector = (
        <SpaceSelector
            projectUuid={projectUuid}
            selectedSpaceUuid={form.values.targetSpaceUuid}
            spaces={targetSpaces}
            isLoading={isLoadingSpaces}
            itemType={
                contentType === ContentReviewContentType.DASHBOARD
                    ? ResourceViewItemType.DASHBOARD
                    : ResourceViewItemType.CHART
            }
            onSelectSpace={(selected) =>
                form.setFieldValue('targetSpaceUuid', selected)
            }
        />
    );
    const destinationLabel = isPromote
        ? (targetSpace?.name ?? 'Shared space')
        : movesContent
          ? `Verified in ${targetSpace?.name ?? 'the space you pick'}`
          : 'Verified in place';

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
                        {spaceSelector}
                    </Stack>
                ) : (
                    <Stack gap="md">
                        {!isPromote && (
                            <Stack gap="sm">
                                <Radio.Group
                                    label="When it is approved"
                                    value={destination}
                                    onChange={(value) =>
                                        setDestination(value as Destination)
                                    }
                                >
                                    <Stack gap="xs" mt="xs">
                                        <Radio
                                            value="keep"
                                            label={`Keep it in ${currentSpaceName ?? 'its space'}`}
                                            description="Reviewers who can edit this space verify it where it is."
                                        />
                                        <Radio
                                            value="move"
                                            label="Move it to another space"
                                            description="Reviewers who can edit the space you pick verify it and move it there."
                                        />
                                    </Stack>
                                </Radio.Group>
                                {movesContent && spaceSelector}
                            </Stack>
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
                                    {destinationLabel}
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
