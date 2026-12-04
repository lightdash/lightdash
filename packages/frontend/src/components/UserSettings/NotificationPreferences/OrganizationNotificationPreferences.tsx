import { Anchor } from '@mantine/core';
import { type FC } from 'react';
import { CommentEmailPreference } from './CommentEmailPreference';

export const OrganizationNotificationPreferences: FC<{
    organizationName: string;
}> = ({ organizationName }) => (
    <CommentEmailPreference
        url="/org/notification-preferences"
        getStatus={({ available, enabled }) => {
            if (!available) return 'channel_unavailable';
            return enabled ? 'on' : 'off';
        }}
        description="When someone is mentioned in a dashboard comment"
        savedMessage={`Saved for everyone in ${organizationName}`}
        emailUnavailable={
            <>
                Email isn't set up on this instance. Add the{' '}
                <Anchor
                    inherit
                    href="https://docs.lightdash.com/self-host/customize-deployment/environment-variables#smtp"
                    target="_blank"
                    rel="noreferrer"
                >
                    SMTP environment variables
                </Anchor>{' '}
                to turn it on.
            </>
        }
    />
);
