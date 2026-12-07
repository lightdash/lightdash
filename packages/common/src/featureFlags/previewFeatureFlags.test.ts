import { FeatureFlags } from '../types/featureFlags';
import {
    isKnownFeatureFlagId,
    PREVIEW_ENABLED_FEATURE_FLAGS,
} from './previewFeatureFlags';

it('keeps individual dbt source compile available as a preview opt-in', () => {
    const flag = FeatureFlags.IndividualDbtSourceCompile;
    expect(isKnownFeatureFlagId(flag)).toBe(true);
    expect(PREVIEW_ENABLED_FEATURE_FLAGS.has(flag)).toBe(false);
});
