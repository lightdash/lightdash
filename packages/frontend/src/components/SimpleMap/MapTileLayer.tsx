import type L from 'leaflet';
import { useEffect, useMemo, type FC } from 'react';
import { TileLayer, useMap, type TileLayerProps } from 'react-leaflet';
import type { TileConfig } from '../../hooks/leaflet/useLeafletMapConfig';
import { useLightdashApi } from '../../providers/LightdashApi/useLightdashApi';
import { AuthenticatedTileLayer } from './AuthenticatedTileLayer';

const ProxiedTileLayer: FC<TileLayerProps> = ({
    url,
    attribution,
    eventHandlers,
}) => {
    const map = useMap();
    const lightdashApi = useLightdashApi();
    const layer = useMemo(
        () => new AuthenticatedTileLayer(url, lightdashApi, { attribution }),
        [url, lightdashApi, attribution],
    );
    useEffect(() => {
        layer.addTo(map);
        return () => {
            layer.remove();
        };
    }, [layer, map]);
    useEffect(() => {
        if (!eventHandlers) return;
        layer.on(eventHandlers);
        return () => {
            layer.off(eventHandlers);
        };
    }, [layer, eventHandlers]);
    return null;
};

const MapTileLayer: FC<{
    tile: TileConfig;
    eventHandlers: L.LeafletEventHandlerFnMap;
}> = ({ tile, eventHandlers }) => {
    if (!tile.url) return null;
    const Component = tile.isProxied ? ProxiedTileLayer : TileLayer;
    return (
        <Component
            url={tile.url}
            attribution={tile.attribution}
            eventHandlers={eventHandlers}
        />
    );
};

export default MapTileLayer;
