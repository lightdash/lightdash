import { useEffect, useSyncExternalStore, type FC } from 'react';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import { useWhiteLabelBrand } from '../../hooks/organization/useWhiteLabelBrand';
import {
    getAppName,
    setAppName,
    subscribeToAppName,
    TAB_TITLE_PREFIX,
} from './documentTitleStore';

type Props = {
    title?: string;
};

const DEFAULT_APP_NAME = 'Lightdash';
export const BrandedAppNameSync: FC = () => {
    const { name, isResolved } = useWhiteLabelBrand();
    const brandName = isResolved ? name || DEFAULT_APP_NAME : null;
    useEffect(() => {
        setAppName(brandName);
    }, [brandName]);
    return null;
};

export const DocumentTitle: FC<Props> = ({ title }) => {
    // SDK embeds share the host's document, so leave its title alone.
    const { mode } = useEmbed();
    const currentAppName = useSyncExternalStore(subscribeToAppName, getAppName);
    if (mode === 'sdk') {
        return null;
    }
    // Iframe embeds are white-labelled: page title only, never the app name.
    // The root title renders outside EmbedProvider, so detect them by route.
    if (window.location.pathname.startsWith('/embed')) {
        return title ? <title>{`${TAB_TITLE_PREFIX}${title}`}</title> : null;
    }

    const fullTitle = currentAppName
        ? title
            ? `${TAB_TITLE_PREFIX}${title} - ${currentAppName}`
            : `${TAB_TITLE_PREFIX}${currentAppName}`
        : `${TAB_TITLE_PREFIX}${title || 'Loading…'}`;
    return <title>{fullTitle}</title>;
};
