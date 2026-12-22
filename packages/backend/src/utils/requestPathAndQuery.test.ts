import { getRequestPathAndQuery } from './requestPathAndQuery';

describe('getRequestPathAndQuery', () => {
    it('returns the path and query of an origin-form request', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '/api/v1',
                path: '/auth/slack',
                originalUrl: '/api/v1/auth/slack?team=1',
            }),
        ).toBe('/api/v1/auth/slack?team=1');
    });

    it('drops the scheme and host of an absolute-form request', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '/api/v1',
                path: '/auth/slack',
                originalUrl: 'http://evil.example/api/v1/auth/slack?team=1',
            }),
        ).toBe('/api/v1/auth/slack?team=1');
    });

    it('adds no ? when there is no query', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '/api/v1',
                path: '/auth/slack',
                originalUrl: '/api/v1/auth/slack',
            }),
        ).toBe('/api/v1/auth/slack');
    });

    it('keeps everything after the first ?', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '',
                path: '/authorize',
                originalUrl: '/authorize?a=1?b=2&u=http://x/y',
            }),
        ).toBe('/authorize?a=1?b=2&u=http://x/y');
    });

    it('ignores a ? that comes after a #', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '',
                path: '/x',
                originalUrl: '/x#a?b=1',
            }),
        ).toBe('/x');
    });

    it('never starts with anything but a single path', () => {
        expect(
            getRequestPathAndQuery({
                baseUrl: '',
                path: '/authorize',
                originalUrl: '//evil.example/authorize',
            }),
        ).toBe('/authorize');
    });
});
