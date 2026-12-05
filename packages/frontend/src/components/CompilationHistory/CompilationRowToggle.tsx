import { ActionIcon } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { type FC, type MouseEvent } from 'react';
import MantineIcon from '../common/MantineIcon';

type CompilationRowToggleProps = {
    opened: boolean;
    controlsId: string;
    onToggle: () => void;
};

export const CompilationRowToggle: FC<CompilationRowToggleProps> = ({
    opened,
    controlsId,
    onToggle,
}) => {
    const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onToggle();
    };

    return (
        <ActionIcon
            size="sm"
            color="gray"
            aria-label="Sources"
            aria-expanded={opened}
            aria-controls={opened ? controlsId : undefined}
            onClick={handleClick}
        >
            <MantineIcon icon={opened ? IconChevronDown : IconChevronRight} />
        </ActionIcon>
    );
};
