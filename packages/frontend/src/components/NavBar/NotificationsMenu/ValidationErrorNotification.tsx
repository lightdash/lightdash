import { type ValidationResponse } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import { NotificationRowContent } from '../../../features/notifications/components/NotificationRowContent';

export const ValidationErrorNotification: FC<{
    projectUuid: string;
    validationData: ValidationResponse[];
    viewed: boolean;
    onRead: () => void;
}> = ({ projectUuid, validationData, viewed, onRead }) => (
    <Menu.Item
        p={0}
        component={Link}
        to={`/generalSettings/projectManagement/${projectUuid}/validator`}
        onClick={onRead}
    >
        <NotificationRowContent
            icon={IconAlertCircle}
            color="red"
            title="Validation errors"
            description={`Validation completed with ${validationData.length} ${validationData.length === 1 ? 'error' : 'errors'}.`}
            viewed={viewed}
            createdAt={validationData[0].createdAt}
        />
    </Menu.Item>
);
