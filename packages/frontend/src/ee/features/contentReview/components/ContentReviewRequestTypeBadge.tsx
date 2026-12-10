import { assertUnreachable, ContentReviewRequestType } from '@lightdash/common';
import { Badge } from '@mantine/core';
import { IconArrowRight, IconCircleCheck } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../../components/common/MantineIcon';
import { getRequestTypeLabel } from '../utils';

const getTypeIcon = (requestType: ContentReviewRequestType) => {
    switch (requestType) {
        case ContentReviewRequestType.PROMOTE:
            return IconArrowRight;
        case ContentReviewRequestType.VERIFY_IN_PLACE:
        case ContentReviewRequestType.VERIFY_AND_MOVE:
            return IconCircleCheck;
        default:
            return assertUnreachable(
                requestType,
                'Unknown review request type',
            );
    }
};

// Tells a reviewer what approving does: moves the content, verifies it where
// it is, or verifies it and moves it
const ContentReviewRequestTypeBadge: FC<{
    requestType: ContentReviewRequestType;
}> = ({ requestType }) => (
    <Badge
        color="gray"
        variant="light"
        size="sm"
        radius="sm"
        tt="none"
        fw={500}
        leftSection={<MantineIcon icon={getTypeIcon(requestType)} size={12} />}
    >
        {getRequestTypeLabel(requestType)}
    </Badge>
);

export default ContentReviewRequestTypeBadge;
