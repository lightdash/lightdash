import { Center } from '@mantine/core';
import { type Icon } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import classes from './FilterGroupSeparator.module.css';

type Props = {
    icon: Icon;
    size?: 'md' | 'sm';
};

const FilterGroupSeparator: FC<Props> = ({ icon, size = 'md' }) => {
    return (
        <Center
            w={size === 'md' ? 30 : 24}
            h={size === 'md' ? 30 : 24}
            flex="0 0 auto"
            bg="ldGray.1"
            className={classes.circle}
        >
            <MantineIcon
                icon={icon}
                color="dimmed"
                size={size === 'md' ? undefined : 16}
            />
        </Center>
    );
};

export default FilterGroupSeparator;
