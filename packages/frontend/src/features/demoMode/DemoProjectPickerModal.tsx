import {
    ContentType,
    ContentSortByColumns,
    type ApiContentResponse,
    type ApiError,
    type HomepageConfig,
    type OrganizationProject,
} from '@lightdash/common';
import { Box, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { Link, useLocation } from 'react-router';
import MantineModal from '../../components/common/MantineModal';
import { useResolvedHomepage } from '../../ee/features/homepageBuilder/hooks/useProjectHomepage';
import { getContent } from '../../hooks/useContent';
import { useProjects } from '../../hooks/useProjects';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import { useAppThumbnailUrl } from '../apps/hooks/useAppThumbnail';
import classes from './DemoProjectPickerModal.module.css';
import { getPickerColumns } from './getPickerColumns';

const FALLBACK_TONES = ['violet', 'teal', 'orange', 'cyan', 'pink', 'lime'];

const CARD_WIDTH = 260;

/** The homepage's main heading: the first `# ` line of its first text block. */
const getHomepageHeading = (
    config: HomepageConfig | undefined,
): string | undefined => {
    const firstText = config?.rows
        .flatMap((row) => row.blocks)
        .find((block) => block.type === 'markdown');
    const heading = firstText?.config.content.match(/^#[ \t]+(.+)$/m)?.[1];
    return heading
        ?.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]/g, '')
        .trim();
};

const useMostViewedDataAppUuid = (projectUuid: string) => {
    const lightdashApi = useLightdashApi();
    return useQuery<ApiContentResponse['results'], ApiError>({
        queryKey: ['demo-project-picker', 'most-viewed-data-app', projectUuid],
        queryFn: () =>
            getContent(lightdashApi, {
                projectUuids: [projectUuid],
                contentTypes: [ContentType.DATA_APP],
                pageSize: 1,
                sortBy: ContentSortByColumns.VIEWS,
                sortDirection: 'desc',
                // Not the reusable custom chart types, which are stored as apps
                dataAppVizsFilter: 'exclude',
            }),
        retry: false,
        refetchOnWindowFocus: false,
    });
};

/**
 * The live thumbnail of the project's most-viewed data app. Falls back to the
 * project's name on a plain tile when there is no app, no thumbnail, or the
 * image fails to load.
 */
const ProjectPicture: FC<{ project: OrganizationProject; tone: string }> = ({
    project,
    tone,
}) => {
    const [imageFailed, setImageFailed] = useState(false);
    const topApp = useMostViewedDataAppUuid(project.projectUuid);
    const app = topApp.data?.data[0];
    const appUuid = app?.uuid;
    const thumbnail = useAppThumbnailUrl(
        project.projectUuid,
        appUuid,
        !!appUuid,
    );
    const thumbnailUrl = imageFailed ? undefined : thumbnail.data?.thumbnailUrl;

    if (thumbnailUrl) {
        return (
            <Box className={classes.picture}>
                <img
                    src={thumbnailUrl}
                    alt={app?.name ?? ''}
                    onError={() => setImageFailed(true)}
                />
            </Box>
        );
    }

    const isLoading =
        topApp.isInitialLoading || (!!appUuid && thumbnail.isInitialLoading);
    if (isLoading) return <Box className={classes.picture} />;

    return (
        <Box
            className={classes.picture}
            data-tone={tone}
            data-testid="demo-project-picker-fallback"
            aria-hidden
        >
            <Text fw={600} fz="lg" ta="center" lineClamp={2}>
                {project.name}
            </Text>
        </Box>
    );
};

const ProjectCard: FC<{
    project: OrganizationProject;
    tone: string;
    onClick: () => void;
}> = ({ project, tone, onClick }) => {
    const homepage = useResolvedHomepage(project.projectUuid);
    const description = getHomepageHeading(homepage.data?.homepage.config);

    return (
        <UnstyledButton
            component={Link}
            to={`/projects/${project.projectUuid}/home`}
            className={classes.card}
            onClick={onClick}
        >
            <ProjectPicture project={project} tone={tone} />
            <Stack gap={4} p="sm">
                <Text fw={600} lineClamp={1}>
                    {project.name}
                </Text>
                {description && (
                    <Text fz="xs" c="dimmed" lineClamp={2}>
                        {description}
                    </Text>
                )}
            </Stack>
        </UnstyledButton>
    );
};

/** The picker itself. Loaded only when DemoProjectPicker decides to show it. */
const DemoProjectPickerModal: FC<{
    projectUuids: string[];
    onShown: () => void;
}> = ({ projectUuids, onShown }) => {
    const { track } = useTracking();
    const { pathname } = useLocation();
    const { data: allProjects } = useProjects();
    const [opened, setOpened] = useState(true);

    // Listed order; projects the visitor can't see are skipped
    const projects = useMemo(
        () =>
            [...new Set(projectUuids)].flatMap(
                (uuid) =>
                    allProjects?.find(
                        (project) => project.projectUuid === uuid,
                    ) ?? [],
            ),
        [projectUuids, allProjects],
    );

    const hasProjects = projects.length > 0;
    const shownRef = useRef(false);
    useEffect(() => {
        if (!hasProjects || shownRef.current) return;
        shownRef.current = true;
        onShown();
        track({
            name: EventName.DEMO_PROJECT_PICKER_SHOWN,
            properties: {
                projectUuids: projects.map((project) => project.projectUuid),
                path: pathname,
            },
        });
    }, [hasProjects, projects, pathname, track, onShown]);

    if (!hasProjects) return null;

    const columns = getPickerColumns(projects.length);

    return (
        <MantineModal
            opened={opened}
            onClose={() => {
                setOpened(false);
                track({
                    name: EventName.DEMO_PROJECT_PICKER_CLOSED,
                    properties: { path: pathname },
                });
            }}
            title="What would you like to explore?"
            size={columns * CARD_WIDTH}
            cancelLabel={false}
        >
            <SimpleGrid
                cols={{ base: 1, xs: Math.min(2, columns), md: columns }}
                data-columns={columns}
                spacing="md"
            >
                {projects.map((project, index) => (
                    <ProjectCard
                        key={project.projectUuid}
                        project={project}
                        tone={FALLBACK_TONES[index % FALLBACK_TONES.length]}
                        onClick={() => {
                            setOpened(false);
                            track({
                                name: EventName.DEMO_PROJECT_PICKER_CLICKED,
                                properties: {
                                    projectUuid: project.projectUuid,
                                    position: index + 1,
                                    path: pathname,
                                },
                            });
                        }}
                    />
                ))}
            </SimpleGrid>
        </MantineModal>
    );
};

export default DemoProjectPickerModal;
