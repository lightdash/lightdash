import { DbtProjectType } from '@lightdash/common';
import {
    bitbucketDefaultValues,
    githubDefaultValues,
    gitlabDefaultValues,
} from './DbtForms/defaultValues';
import { asLightdashYamlSource } from './lightdashYamlSource';

describe('asLightdashYamlSource', () => {
    it('turns a GitHub connection into a Lightdash YAML source', () => {
        expect(
            asLightdashYamlSource({ ...githubDefaultValues, target: 'prod' }),
        ).toMatchObject({
            type: DbtProjectType.GITHUB,
            semanticLayer: 'lightdash',
            target: undefined,
            selector: undefined,
            environment: undefined,
        });
    });

    it('keeps a Bitbucket Lightdash YAML source on Bitbucket Cloud', () => {
        expect(
            asLightdashYamlSource({
                ...bitbucketDefaultValues,
                host_domain: 'bitbucket.example.com',
            }),
        ).toMatchObject({
            type: DbtProjectType.BITBUCKET,
            semanticLayer: 'lightdash',
            host_domain: 'bitbucket.org',
        });
    });

    it('leaves a host that cannot hold Lightdash YAML unchanged', () => {
        const gitlab = { ...gitlabDefaultValues };
        expect(asLightdashYamlSource(gitlab)).toBe(gitlab);
    });
});
