import {
    type LightdashModel,
    type LiveSourceFieldEditor,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { parse } from 'yaml';
import { z } from 'zod';

/**
 * The model YAML someone saved for a live source, by model name, kept in
 * the source's settings under `models`. A model with nothing saved uses the
 * generated YAML. Refresh never writes it.
 */
export type LiveSourceStoredModel = {
    yaml: string;
    lastEdit: LiveSourceFieldEditor | null;
};

export type LiveSourceStoredModels = Record<string, LiveSourceStoredModel>;

const storedModelsSchema = z.object({
    models: z
        .record(
            z.string(),
            z.object({
                yaml: z.string(),
                lastEdit: z
                    .object({
                        userUuid: z.string(),
                        userName: z.string(),
                        at: z.string(),
                    })
                    .nullable()
                    .catch(null),
            }),
        )
        .nullish()
        .catch(null),
});

export const parseLiveSourceStoredModels = (
    apiSource: unknown,
): LiveSourceStoredModels => {
    const parsed = storedModelsSchema.safeParse(apiSource);
    return (parsed.success && parsed.data.models) || {};
};

/**
 * A live source's model documents as the YAML its build reads, by model
 * name: each document is named for its explore, `<sourceName>_<model>`.
 * Documents keep their editors in history, so none is named here.
 */
export const toLiveSourceStoredModels = (
    documents: { name: string; content: string }[],
    sourceName: string,
): LiveSourceStoredModels => {
    const prefix = `${sourceName}_`;
    return Object.fromEntries(
        documents.flatMap(({ name, content }) =>
            name.startsWith(prefix)
                ? [
                      [
                          name.slice(prefix.length),
                          { yaml: content, lastEdit: null },
                      ],
                  ]
                : [],
        ),
    );
};

/** Saved model YAML as a model, or null when it no longer parses as one. */
export const parseLiveSourceStoredModel = (
    yaml: string,
    model: string,
): LightdashModel | null => {
    try {
        return parseLightdashModel(parse(yaml), `${model}.yml`);
    } catch {
        return null;
    }
};
