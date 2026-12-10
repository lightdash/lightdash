// The session version read while a credential was verified, kept off the
// user object so it never reaches an API response.
const observedVersions = new WeakMap<object, number>();

export const setObservedSessionVersion = (user: object, version: number) => {
    observedVersions.set(user, version);
};

export const getObservedSessionVersion = (user: object): number | undefined =>
    observedVersions.get(user);
