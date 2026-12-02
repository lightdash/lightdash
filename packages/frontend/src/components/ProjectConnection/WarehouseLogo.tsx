import { assertUnreachable } from '@lightdash/common';
import { type FC } from 'react';
import MantineIcon from '../common/MantineIcon';
import { type SelectedWarehouse } from './ProjectConnectFlow/types';
import { WarehouseTypeLabels } from './ProjectConnectFlow/utils';
import classes from './WarehouseLogo.module.css';

export const WarehouseLogo: FC<{ type?: SelectedWarehouse; size: number }> = ({
    type,
    size,
}) => {
    const item = WarehouseTypeLabels.find((w) => w.key === type);
    if (!item) return null;
    switch (item.iconType) {
        case 'image':
            return (
                <img
                    className={classes.logo}
                    src={item.image}
                    alt={item.label}
                    width={size}
                    height={size}
                />
            );
        case 'icon':
            return <MantineIcon size={size} icon={item.Icon} />;
        default:
            return assertUnreachable(item, 'Unknown icon type');
    }
};
