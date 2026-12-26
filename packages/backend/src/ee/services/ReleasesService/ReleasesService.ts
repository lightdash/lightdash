import { subject } from '@casl/ability';
import {
    assertIsAccountWithOrg,
    assertRegisteredAccount,
    FeatureFlags,
    ForbiddenError,
    LightdashError,
    LightdashMode,
    PrivateReleasesResponseSchema,
    PrivateReleaseVersionSchema,
    TooManyRequestsError,
    type Account,
    type PrivateReleasesResults,
} from '@lightdash/common';
import type { LightdashConfig } from '../../../config/parseConfig';
import type { FeatureFlagModel } from '../../../models/FeatureFlagModel/FeatureFlagModel';
import { BaseService } from '../../../services/BaseService';

const unavailable = () =>
    new LightdashError({
        name: 'ReleasesUnavailableError',
        message: 'Release information is temporarily unavailable.',
        statusCode: 503,
        data: {},
    });

const MAX_BYTES = 4 * 1024 * 1024;

async function readFeed(response: Response) {
    if (!response.body) throw unavailable();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for await (const chunk of response.body) {
            size += chunk.byteLength;
            if (size > MAX_BYTES) throw unavailable();
            chunks.push(chunk);
        }
        const input: unknown = JSON.parse(
            Buffer.concat(chunks).toString('utf8'),
        );
        return PrivateReleasesResponseSchema.parse(input).results;
    } catch {
        throw unavailable();
    }
}

export class ReleasesService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly featureFlagModel: Pick<FeatureFlagModel, 'get'>;

    constructor({
        lightdashConfig,
        featureFlagModel,
    }: {
        lightdashConfig: LightdashConfig;
        featureFlagModel: Pick<FeatureFlagModel, 'get'>;
    }) {
        super();
        this.lightdashConfig = lightdashConfig;
        this.featureFlagModel = featureFlagModel;
    }

    async getReleases(account: Account): Promise<PrivateReleasesResults> {
        assertRegisteredAccount(account);
        assertIsAccountWithOrg(account);
        const { organizationUuid } = account.organization;
        const {
            mode,
            license: { licenseKey },
            roadmap,
        } = this.lightdashConfig;
        if (
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            ) ||
            ![LightdashMode.DEFAULT, LightdashMode.DEV].includes(mode) ||
            !licenseKey
        ) {
            throw new ForbiddenError();
        }

        const { enabled } = await this.featureFlagModel.get({
            user: { organizationUuid, userUuid: account.user.userUuid },
            featureFlagId: FeatureFlags.PrivateReleases,
        });
        if (!enabled) throw new ForbiddenError();

        let response: Response;
        try {
            const url = new URL('/api/v1/releases', roadmap.baseUrl);
            const local =
                mode === LightdashMode.DEV &&
                url.hostname === '127.0.0.1' &&
                url.protocol === 'http:';
            if (url.protocol !== 'https:' && !local) throw unavailable();
            response = await fetch(url.toString(), {
                redirect: 'manual',
                headers: { 'lightdash-license-key': licenseKey },
                signal: AbortSignal.timeout(15_000),
            });
        } catch {
            throw unavailable();
        }

        if (response.status === 401 || response.status === 403)
            throw new ForbiddenError();
        if (response.status === 429) throw new TooManyRequestsError();
        if (response.status !== 200) throw unavailable();

        const installed = PrivateReleaseVersionSchema.safeParse(
            process.env.LIGHTDASH_PRIVATE_VERSION,
        );
        return {
            ...(await readFeed(response)),
            installedVersion: installed.success ? installed.data : null,
        };
    }
}
