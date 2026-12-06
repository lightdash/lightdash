import { type ApiConnectorType } from '@lightdash/common';
import { Track as AnalyticsTrack } from '@rudderstack/rudder-sdk-node';

type BaseTrack = Omit<AnalyticsTrack, 'context'>;

type LiveSourceProperties = {
    organizationId: string;
    projectId: string;
    externalConnectionUuid: string;
    integration: ApiConnectorType | null;
};

/** A live source created, edited, deleted or given a new secret. */
export type LiveSourceLifecycleEvent = BaseTrack &
    (
        | {
              event: 'live_source.created';
              properties: LiveSourceProperties & { authType: string };
          }
        | {
              event:
                  | 'live_source.updated'
                  | 'live_source.deleted'
                  | 'live_source.secret_rotated';
              properties: LiveSourceProperties;
          }
    );
