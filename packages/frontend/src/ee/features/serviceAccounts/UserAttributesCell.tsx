import {
    type Group as OrganizationGroup,
    type UserAttribute,
} from '@lightdash/common';
import {
    Badge,
    Box,
    Divider,
    Group,
    Pill,
    ScrollArea,
    SimpleGrid,
    Stack,
    Text,
} from '@mantine/core';
import { type FC } from 'react';
import TruncatedText from '../../../components/common/TruncatedText';
import { type AttributeSource, getAttributeSources } from './attributeSources';
import { ServiceAccountHoverCard } from './ServiceAccountHoverCard';

type Props = {
    userUuid: string;
    attributes: UserAttribute[];
    memberships: OrganizationGroup[];
};

const labelProps = { size: 'xs', c: 'dimmed', fw: 500 } as const;

const dimmedTextProps = {
    fz: 'xs',
    c: 'dimmed',
    lh: 'var(--mantine-spacing-lg)',
} as const;

const scrollAreaProps = {
    mr: '-xs',
    type: 'auto',
    scrollbars: 'y',
    offsetScrollbars: 'y',
    scrollbarSize: 'var(--mantine-spacing-xs)',
} as const;

const AttributeBlock: FC<{
    name: string;
    sources: AttributeSource[];
    withDivider: boolean;
}> = ({ name, sources, withDivider }) => {
    const rows = sources.length ? sources : [{ source: '', values: [] }];
    return (
        <>
            {withDivider && <Divider />}
            <Stack gap="calc(var(--mantine-spacing-xs) / 2)">
                {rows.map(({ source, values }, index) => (
                    <SimpleGrid key={source} cols={3} spacing="xs">
                        {index === 0 ? (
                            <TruncatedText maxWidth="100%">
                                {name}
                            </TruncatedText>
                        ) : (
                            <Box />
                        )}
                        {values.length ? (
                            <Pill.Group size="xs" py="one">
                                {values.map((value) => (
                                    <Pill key={value} title={value}>
                                        {value}
                                    </Pill>
                                ))}
                            </Pill.Group>
                        ) : (
                            <Text {...dimmedTextProps}>No value</Text>
                        )}
                        <TruncatedText maxWidth="100%" {...dimmedTextProps}>
                            {source}
                        </TruncatedText>
                    </SimpleGrid>
                ))}
            </Stack>
        </>
    );
};

export const UserAttributesCell: FC<Props> = ({
    userUuid,
    attributes,
    memberships,
}) => {
    if (!attributes.length && !memberships.length) return null;

    const blocks = attributes.map((attribute) => ({
        name: attribute.name,
        sources: getAttributeSources(attribute, userUuid, memberships),
    }));
    const count = blocks.filter(({ sources }) => sources.length).length;

    return (
        <ServiceAccountHoverCard
            title="User attributes"
            withTable
            target={
                <Badge radius="xs" size="sm">
                    {count} {count === 1 ? 'attribute' : 'attributes'}
                </Badge>
            }
        >
            {blocks.length > 0 && (
                <>
                    <SimpleGrid cols={3} spacing="xs">
                        <Text {...labelProps}>Attribute</Text>
                        <Text {...labelProps}>Values</Text>
                        <Text {...labelProps}>Source</Text>
                    </SimpleGrid>
                    <Divider />
                    <ScrollArea.Autosize
                        mih="var(--mantine-spacing-lg)"
                        mah={320}
                        flex="0 1000 auto"
                        {...scrollAreaProps}
                        viewportProps={{
                            role: 'region',
                            'aria-label': 'User attributes',
                        }}
                    >
                        <Stack gap="xs">
                            {blocks.map(({ name, sources }, index) => (
                                <AttributeBlock
                                    key={name}
                                    name={name}
                                    sources={sources}
                                    withDivider={index > 0}
                                />
                            ))}
                        </Stack>
                    </ScrollArea.Autosize>
                </>
            )}
            {memberships.length > 0 && (
                <>
                    {blocks.length > 0 && <Divider />}
                    <Text {...labelProps}>Groups</Text>
                    <ScrollArea.Autosize
                        mih="var(--mantine-spacing-lg)"
                        mah={132}
                        {...scrollAreaProps}
                        viewportProps={{
                            role: 'region',
                            'aria-label': 'Groups',
                        }}
                    >
                        <Group gap="xs">
                            {memberships.map(({ uuid, name }) => (
                                <Badge
                                    key={uuid}
                                    title={name}
                                    radius="xs"
                                    size="sm"
                                >
                                    {name}
                                </Badge>
                            ))}
                        </Group>
                    </ScrollArea.Autosize>
                </>
            )}
        </ServiceAccountHoverCard>
    );
};
