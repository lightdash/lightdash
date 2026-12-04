import { ActionIcon, Button, Menu } from '@mantine/core';
import { IconCheck, IconLink } from '@tabler/icons-react';
import { type FC } from 'react';
import { useLocation } from 'react-router';
import { useAsyncClipboard } from '../../../hooks/useAsyncClipboard';
import { useCreateShareMutation } from '../../../hooks/useShare';
import MantineIcon from '../MantineIcon';

const useCopyShareLink = (url?: { pathname: string; search: string }) => {
    const location = useLocation();
    const { isLoading, mutateAsync: createShareUrl } = useCreateShareMutation();
    const getSharedUrl = async () => {
        const response = await createShareUrl({
            path: url?.pathname ?? location.pathname,
            params: url?.search ?? location.search,
        });
        return response.shareUrl;
    };
    return { isLoading, ...useAsyncClipboard(getSharedUrl) };
};

export const ShareShortLinkMenuItem: FC = () => {
    const { isLoading, handleCopy } = useCopyShareLink();
    return (
        <Menu.Item
            leftSection={<MantineIcon icon={IconLink} />}
            disabled={isLoading}
            onClick={handleCopy}
        >
            Copy share link
        </Menu.Item>
    );
};

const ShareShortLinkButton: FC<{
    disabled?: boolean;
    withLabel?: boolean;
    url?: { pathname: string; search: string };
    /** Look of the icon-only button; the Explorer's quiet toolbars use subtle. */
    variant?: 'default' | 'subtle';
}> = ({ disabled, url, withLabel = false, variant = 'default' }) => {
    const { isLoading, handleCopy, copied } = useCopyShareLink(url);
    const isDisabled = disabled || isLoading;

    if (withLabel) {
        return (
            <Button
                variant="subtle"
                onClick={handleCopy}
                disabled={isDisabled}
                aria-label={copied ? 'Link copied' : 'Copy share link'}
                leftSection={
                    <MantineIcon icon={copied ? IconCheck : IconLink} />
                }
            >
                {copied ? 'Copied' : 'Share'}
            </Button>
        );
    }

    return (
        <ActionIcon
            aria-label={copied ? 'Link copied' : 'Copy share link'}
            variant={variant}
            onClick={handleCopy}
            disabled={isDisabled}
            color="gray"
        >
            <MantineIcon
                icon={copied ? IconCheck : IconLink}
                color={copied ? 'green' : undefined}
            />
        </ActionIcon>
    );
};

export default ShareShortLinkButton;
