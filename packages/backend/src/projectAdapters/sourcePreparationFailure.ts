const preparationFailures = new WeakSet<Error>();

export const markSourcePreparationFailure = (error: unknown): void => {
    if (error instanceof Error) preparationFailures.add(error);
};

export const isSourcePreparationFailure = (error: unknown): boolean =>
    error instanceof Error && preparationFailures.has(error);
