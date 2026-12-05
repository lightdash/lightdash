import betterAjvErrors from '@sidvind/better-ajv-errors';
import Ajv from 'ajv';
import AjvErrors from 'ajv-errors';
import * as yaml from 'js-yaml';
import { validateParameterNames } from '../compiler/parameters';
import {
    getUnreadableDateDefaults,
    getUnreadableDateRangeDefaults,
    unreadableDateDefaultsMessage,
    unreadableDateRangeDefaultsMessage,
} from '../parameters/parameterDefaults';
import lightdashProjectConfigSchema from '../schemas/json/lightdash-project-config-1.0.json';
import { LightdashProjectConfigError, ParseError } from '../types/errors';
import {
    DEFAULT_SPOTLIGHT_CONFIG,
    type LightdashProjectConfig,
} from '../types/lightdashProjectConfig';
import { TimeFrames } from '../types/timeFrames';

const defaultConfig: LightdashProjectConfig = {
    spotlight: DEFAULT_SPOTLIGHT_CONFIG,
};
export const loadLightdashProjectConfig = async (
    yamlFileContents: string,
    onLoaded?: (config: LightdashProjectConfig) => Promise<void>,
): Promise<LightdashProjectConfig> => {
    if (yamlFileContents.trim() === '') {
        return defaultConfig;
    }
    // Type assertion for the loaded YAML config
    const loadedConfig = yaml.load(
        yamlFileContents,
    ) as Partial<LightdashProjectConfig>;
    // Merge the loaded config with the default config
    const configFile: LightdashProjectConfig = {
        ...defaultConfig,
        ...loadedConfig,
    };
    const ajv = new Ajv({
        coerceTypes: true,
        allErrors: true,
        allowUnionTypes: true,
    });
    // This method call extends JSON schema to utilize AJV Errors
    AjvErrors(ajv);
    const validate = ajv.compile<LightdashProjectConfig>(
        lightdashProjectConfigSchema,
    );

    if (!validate(configFile)) {
        const errors = betterAjvErrors(
            lightdashProjectConfigSchema,
            configFile,
            validate.errors || [],
            { indent: 2 },
        );
        throw new ParseError(
            `Invalid lightdash.config.yml with errors:\n${errors}`,
        );
    }

    if (configFile.parameters == null) {
        configFile.parameters = undefined;
    }

    const {
        isInvalid: hasInvalidParameterNames,
        invalidParameters,
        reservedParameters,
    } = validateParameterNames(configFile.parameters);

    if (hasInvalidParameterNames) {
        throw new LightdashProjectConfigError(
            `Invalid lightdash.config.yml with invalid parameter names: ${invalidParameters.join(
                ', ',
            )}`,
            { invalidParameters },
        );
    }

    // Collisions with a reserved name don't fail config load: the user param wins; warn.
    if (reservedParameters.length > 0) {
        // eslint-disable-next-line no-console
        console.warn(
            `lightdash.config.yml: parameter${
                reservedParameters.length > 1 ? 's' : ''
            } ${reservedParameters.join(', ')} ${
                reservedParameters.length > 1 ? 'override' : 'overrides'
            } a reserved system variable and will take priority over it.`,
        );
    }

    const unreadableDateDefaults = getUnreadableDateDefaults(
        configFile.parameters,
    );
    if (unreadableDateDefaults.length > 0) {
        // eslint-disable-next-line no-console
        console.warn(
            `lightdash.config.yml: ${unreadableDateDefaultsMessage(unreadableDateDefaults)}`,
        );
    }

    const unreadableDateRangeDefaults = getUnreadableDateRangeDefaults(
        configFile.parameters,
    );
    if (unreadableDateRangeDefaults.length > 0) {
        // eslint-disable-next-line no-console
        console.warn(
            `lightdash.config.yml: ${unreadableDateRangeDefaultsMessage(unreadableDateRangeDefaults)}`,
        );
    }

    if (configFile.custom_granularities) {
        const timeFrameValues = new Set(
            Object.values(TimeFrames).map((v) => v.toLowerCase()),
        );
        const conflicting = Object.keys(configFile.custom_granularities).filter(
            (name) => timeFrameValues.has(name.toLowerCase()),
        );
        if (conflicting.length > 0) {
            throw new LightdashProjectConfigError(
                `Custom granularity names conflict with standard time intervals: ${conflicting.join(', ')}`,
                { invalidParameters: conflicting },
            );
        }
    }

    if (onLoaded) {
        await onLoaded(configFile);
    }

    return configFile;
};
