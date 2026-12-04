import { ParseError } from '../types/errors';
import { type LightdashModel } from '../types/lightdashModel';

/**
 * The live sources a project's models may read: each live source's name in
 * the project, such as `google_analytics`, with the tables of its catalog.
 */
export type LiveSourceTables = Readonly<Record<string, readonly string[]>>;

/** A model that reads a live source instead of the warehouse. */
export type LiveSourceModel<M extends LightdashModel = LightdashModel> = M & {
    live_source: string;
};

export const isLiveSourceModel = <M extends LightdashModel>(
    model: M,
): model is LiveSourceModel<M> => model.live_source !== undefined;

/**
 * Checks that a model with `live_source` reads a live source the project
 * has, and a table of that live source's catalog. A model without it reads
 * the warehouse, and passes unchecked.
 */
export const assertLiveSourceModelBinding = (
    model: LightdashModel,
    liveSources: LiveSourceTables,
    where: string = `model "${model.name}"`,
): void => {
    if (!isLiveSourceModel(model)) return;
    const tables = Object.hasOwn(liveSources, model.live_source)
        ? liveSources[model.live_source]
        : undefined;
    if (!tables) {
        throw new ParseError(
            `Invalid Lightdash model in ${where}: live source "${model.live_source}" doesn't exist in this project`,
        );
    }
    if (!tables.includes(model.sql_from)) {
        throw new ParseError(
            `Invalid Lightdash model in ${where}: live source "${model.live_source}" has no table "${model.sql_from}"`,
        );
    }
};
