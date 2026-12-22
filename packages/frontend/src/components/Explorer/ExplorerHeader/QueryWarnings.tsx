import { type QueryWarning } from '@lightdash/common';
import {
    Box,
    Divider,
    Stack,
    Title,
    ActionIcon,
    Popover,
    Tooltip,
} from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import MarkdownPreview from '@uiw/react-markdown-preview';
import { Fragment, useState, type FC } from 'react';
import rehypeExternalLinks from 'rehype-external-links';
import {
    markdownSanitizeRehypePlugins,
    markdownUrlTransform,
} from '../../../utils/markdownUtils';
import MantineIcon from '../../common/MantineIcon';
import PaginateControl from '../../common/PaginateControl';
import classes from './ExplorerHeader.module.css';

const WARNINGS_PER_PAGE = 3;

type QueryWarningsProps = {
    queryWarnings: QueryWarning[];
};

const QueryWarnings: FC<QueryWarningsProps> = ({ queryWarnings }) => {
    const [warningsPopoverOpened, setWarningsPopoverOpened] = useState(false);
    const [warningsPage, setWarningsPage] = useState(1);

    return (
        <Popover
            opened={warningsPopoverOpened}
            onClose={() => setWarningsPopoverOpened(false)}
            position="bottom"
            width={400}
            withArrow
        >
            <Popover.Target>
                <Tooltip label="Query warnings">
                    <ActionIcon
                        color="yellow"
                        onClick={() => {
                            setWarningsPopoverOpened((o) => !o);
                            if (!warningsPopoverOpened) {
                                setWarningsPage(1);
                            }
                        }}
                    >
                        <MantineIcon icon={IconAlertCircle} />
                    </ActionIcon>
                </Tooltip>
            </Popover.Target>
            <Popover.Dropdown>
                <Title order={6}>Query warnings</Title>
                <Stack gap="xs" mt={'md'}>
                    {queryWarnings
                        .slice(
                            (warningsPage - 1) * WARNINGS_PER_PAGE,
                            warningsPage * WARNINGS_PER_PAGE,
                        )
                        .map((warning, index, array) => (
                            <Fragment key={index}>
                                <Box>
                                    <MarkdownPreview
                                        urlTransform={markdownUrlTransform}
                                        source={warning.message}
                                        rehypePlugins={[
                                            ...markdownSanitizeRehypePlugins,
                                            [
                                                rehypeExternalLinks,
                                                { target: '_blank' },
                                            ],
                                        ]}
                                        className={classes.warningMarkdown}
                                    />
                                </Box>
                                {index < array.length - 1 && (
                                    <Divider color="ldGray.2" />
                                )}
                            </Fragment>
                        ))}
                </Stack>
                {queryWarnings.length > WARNINGS_PER_PAGE && (
                    <Box mt="md">
                        <PaginateControl
                            currentPage={warningsPage}
                            totalPages={Math.ceil(
                                queryWarnings.length / WARNINGS_PER_PAGE,
                            )}
                            onPreviousPage={() =>
                                setWarningsPage((p) => Math.max(1, p - 1))
                            }
                            hasPreviousPage={warningsPage > 1}
                            onNextPage={() =>
                                setWarningsPage((p) =>
                                    Math.min(
                                        Math.ceil(
                                            queryWarnings.length /
                                                WARNINGS_PER_PAGE,
                                        ),
                                        p + 1,
                                    ),
                                )
                            }
                            hasNextPage={
                                warningsPage <
                                Math.ceil(
                                    queryWarnings.length / WARNINGS_PER_PAGE,
                                )
                            }
                            justify="center"
                        />
                    </Box>
                )}
            </Popover.Dropdown>
        </Popover>
    );
};

export default QueryWarnings;
