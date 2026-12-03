import type { ContentType } from './content';
import type {
    ResourceViewChartItem,
    ResourceViewDashboardItem,
    ResourceViewDataAppItem,
    ResourceViewDocumentItem,
    ResourceViewSpaceItem,
} from './resourceViewItem';

export type ToggleFavoriteRequest = {
    contentType: ContentType;
    contentUuid: string;
};

export type ToggleFavoriteResponse = {
    isFavorite: boolean;
    contentType: ContentType;
    contentUuid: string;
};

export type ReorderFavoritesRequest = {
    /** Every favorite in the project, in the order to show them */
    contentUuids: string[];
};

export type FavoriteItems = Array<
    | ResourceViewChartItem
    | ResourceViewDashboardItem
    | ResourceViewSpaceItem
    | ResourceViewDataAppItem
    | ResourceViewDocumentItem
>;

export type ApiFavoriteItems = {
    status: 'ok';
    results: FavoriteItems;
};

export type ApiToggleFavorite = {
    status: 'ok';
    results: ToggleFavoriteResponse;
};
