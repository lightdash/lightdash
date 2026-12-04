import { type FC } from 'react';
import { CommentEmailPreference } from './CommentEmailPreference';

export const MyNotificationPreferences: FC = () => (
    <CommentEmailPreference
        url="/user/me/notification-preferences"
        getStatus={({ status }) => status}
        description="When someone mentions you in a dashboard comment"
        savedMessage="Saved for you only"
        emailUnavailable="Email isn't set up on this instance."
    />
);
