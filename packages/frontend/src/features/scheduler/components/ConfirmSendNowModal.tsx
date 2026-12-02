import { Button } from '@mantine/core';
import { IconSend } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineModal from '../../../components/common/MantineModal';
import { type SchedulerDeliveryType } from './types';

type ConfirmSendNowModalProps = {
    opened: boolean;
    schedulerName: string;
    deliveryType: SchedulerDeliveryType | 'sync';
    loading?: boolean;
    onClose: () => void;
    onConfirm: () => void;
};

const DESCRIPTION_BY_TYPE: Record<
    ConfirmSendNowModalProps['deliveryType'],
    string
> = {
    sync: 'This will update the selected Google Sheet now. Future runs will follow the configured schedule.',
    scheduled:
        'This will trigger the scheduled delivery immediately. It will not change or affect the configured schedule or future deliveries.',
    alert: 'This will evaluate the alert and send it immediately if the threshold is met. It will not change or affect the configured schedule.',
};

const ConfirmSendNowModal: FC<ConfirmSendNowModalProps> = ({
    opened,
    schedulerName,
    deliveryType,
    loading,
    onClose,
    onConfirm,
}) => {
    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title={`${deliveryType === 'sync' ? 'Sync' : 'Send'} “${schedulerName}” now?`}
            icon={IconSend}
            size="md"
            actions={
                <Button onClick={onConfirm} loading={loading}>
                    {deliveryType === 'sync' ? 'Sync now' : 'Send now'}
                </Button>
            }
            description={DESCRIPTION_BY_TYPE[deliveryType]}
        />
    );
};

export default ConfirmSendNowModal;
