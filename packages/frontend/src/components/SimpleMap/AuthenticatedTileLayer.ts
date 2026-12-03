import L from 'leaflet';
import { type LightdashApi } from '../../api';

// Fetch through the shared API helper so SDK/iframe embeds send their JWT too.
// Leaflet's default <img src> requests cannot attach authentication headers.
export class AuthenticatedTileLayer extends L.GridLayer {
    private readonly requests = new Map<HTMLImageElement, AbortController>();

    constructor(
        private readonly url: string,
        private readonly lightdashApi: LightdashApi,
        options: L.GridLayerOptions,
    ) {
        // Match the default maxZoom of Leaflet's standard TileLayer.
        super({ maxZoom: 18, ...options });
        this.on('tileunload', ({ tile }: L.TileEvent) => {
            const image = tile as HTMLImageElement;
            this.requests.get(image)?.abort();
            this.requests.delete(image);
            image.onload = null;
            image.onerror = null;
            if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
        });
    }

    getTileUrl(coords: L.Coords): string {
        return L.Util.template(this.url, coords);
    }

    createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
        const image = document.createElement('img');
        image.alt = '';
        const controller = new AbortController();
        this.requests.set(image, controller);
        const finish = (error?: Error) => {
            if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
            this.requests.delete(image);
            if (!controller.signal.aborted) done(error, image);
        };
        image.onload = () => finish();
        image.onerror = () => finish(new Error('Unable to display map tile'));
        void this.lightdashApi
            .stream({
                method: 'GET',
                url: this.getTileUrl(coords),
                signal: controller.signal,
            })
            .then((response) => response.blob())
            .then((blob) => {
                if (!controller.signal.aborted) {
                    image.src = URL.createObjectURL(blob);
                }
            })
            .catch(() => finish(new Error('Unable to load map tile')));
        return image;
    }
}
