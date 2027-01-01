import { subject } from '@casl/ability';
import {
    Account,
    assertIsAccountWithOrg,
    ForbiddenError,
    isUserWithOrg,
    NotFoundError,
    ParameterError,
    SessionUser,
    ShareUrl,
} from '@lightdash/common';
import { nanoid as nanoidGenerator } from 'nanoid';
import { LightdashAnalytics } from '../../analytics/LightdashAnalytics';
import { LightdashConfig } from '../../config/parseConfig';
import { type AgentActionLogModel } from '../../models/AgentActionLogModel';
import { ShareModel } from '../../models/ShareModel';
import { getContentWriteAgentIdentity } from '../AiAccessService/agentExecutionContext';
import { recordAgentAction } from '../AiAccessService/logAgentContentWrite';
import { BaseService } from '../BaseService';

type ShareServiceArguments = {
    agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;
    analytics: LightdashAnalytics;
    shareModel: ShareModel;
    lightdashConfig: Pick<LightdashConfig, 'siteUrl'>;
};

export class ShareService extends BaseService {
    private readonly agentActionLogModel: Pick<AgentActionLogModel, 'insert'>;

    private readonly lightdashConfig: Pick<LightdashConfig, 'siteUrl'>;

    private readonly analytics: LightdashAnalytics;

    private readonly shareModel: ShareModel;

    private validateShareUrl(path: string, params: string) {
        const error = new ParameterError(
            'Share URL path must be a relative in-app path starting with /',
        );
        const url = `${path}${params}`;

        if (!url.startsWith('/') || url.startsWith('//')) {
            throw error;
        }

        let isSameOrigin: boolean;
        try {
            isSameOrigin =
                new URL(url, this.lightdashConfig.siteUrl).origin ===
                new URL(this.lightdashConfig.siteUrl).origin;
        } catch {
            throw error;
        }

        if (!isSameOrigin) {
            throw error;
        }
    }

    constructor(args: ShareServiceArguments) {
        super();
        this.agentActionLogModel = args.agentActionLogModel;
        this.lightdashConfig = args.lightdashConfig;
        this.analytics = args.analytics;
        this.shareModel = args.shareModel;
    }

    private shareUrlWithHost(shareUrl: ShareUrl) {
        this.validateShareUrl(shareUrl.path, shareUrl.params);
        const host = this.lightdashConfig.siteUrl;
        return {
            ...shareUrl,
            host,
            shareUrl: `${host}/share/${shareUrl.nanoid}`,
            url: `${shareUrl.path}${shareUrl.params}`,
        };
    }

    async getShareUrl(account: Account, nanoid: string): Promise<ShareUrl> {
        assertIsAccountWithOrg(account);
        const shareUrl = await this.shareModel.getSharedUrl(nanoid);
        if (!shareUrl.organizationUuid) {
            throw new NotFoundError('Shared link does not exist');
        }

        const auditedAbility = this.createAuditedAbility(account);
        if (
            auditedAbility.withStoredOwner(shareUrl.organizationUuid).cannot(
                'view',
                subject('OrganizationMemberProfile', {
                    organizationUuid: shareUrl.organizationUuid,
                    metadata: { shareNanoid: shareUrl.nanoid },
                }),
            )
        ) {
            throw new ForbiddenError();
        }
        this.analytics.track({
            userId: account.user.id,
            event: 'share_url.used',
            properties: {
                path: shareUrl.path,
                organizationId: account.organization.organizationUuid,
            },
        });
        return this.shareUrlWithHost(shareUrl);
    }

    async createShareUrl(
        user: SessionUser,
        path: string,
        params: string,
    ): Promise<ShareUrl> {
        if (!isUserWithOrg(user)) {
            throw new ForbiddenError('User is not part of an organization');
        }
        this.validateShareUrl(path, params);
        const shareUrl = await this.shareModel.createSharedUrl({
            path,
            params,
            nanoid: nanoidGenerator(),
            organizationUuid: user.organizationUuid,
            createdByUserUuid: user.userUuid,
        });

        await recordAgentAction({
            model: this.agentActionLogModel,
            agentIdentity: getContentWriteAgentIdentity({
                userUuid: user.userUuid,
                organizationUuid: user.organizationUuid,
            }),
            projectUuid: null,
            objectType: 'share',
            objectUuid: null,
            objectId: shareUrl.nanoid,
            versionUuid: null,
            action: 'create',
            outcome: 'allowed',
            policyLayer: null,
            reasonCode: null,
        });
        this.analytics.track({
            userId: user.userUuid,
            event: 'share_url.created',
            properties: {
                path: shareUrl.path,
                organizationId: user.organizationUuid,
            },
        });

        return this.shareUrlWithHost(shareUrl);
    }
}
