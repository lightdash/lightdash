import { TimeZone } from '../types/timezone';
import { getWindowsTimeZone, WINDOWS_TIME_ZONES } from './windowsTimeZones';

const UNMAPPED = new Set<string>([TimeZone['Antarctica/Troll']]);

describe('getWindowsTimeZone', () => {
    test.each([
        ['UTC', 'UTC'],
        ['Etc/UTC', 'UTC'],
        ['Europe/London', 'GMT Standard Time'],
        ['Europe/Paris', 'Romance Standard Time'],
        ['Europe/Berlin', 'W. Europe Standard Time'],
        ['America/New_York', 'Eastern Standard Time'],
        ['America/Los_Angeles', 'Pacific Standard Time'],
        ['Asia/Tokyo', 'Tokyo Standard Time'],
        ['Australia/Sydney', 'AUS Eastern Standard Time'],
        // CLDR lists the older spelling; the current IANA name maps too
        ['Asia/Calcutta', 'India Standard Time'],
        ['Asia/Kolkata', 'India Standard Time'],
        ['Europe/Kiev', 'FLE Standard Time'],
        ['Europe/Kyiv', 'FLE Standard Time'],
    ])('%s -> %s', (iana, windows) => {
        expect(getWindowsTimeZone(iana)).toBe(windows);
    });

    test('every selectable timezone maps, except those with no Windows equivalent', () => {
        const unmapped = Object.values(TimeZone).filter((timezone) => {
            try {
                getWindowsTimeZone(timezone);
                return false;
            } catch {
                return true;
            }
        });
        expect(new Set(unmapped)).toEqual(UNMAPPED);
    });

    test('each IANA zone belongs to exactly one Windows zone', () => {
        const ianaNames = Object.values(WINDOWS_TIME_ZONES).flat();
        expect(new Set(ianaNames).size).toBe(ianaNames.length);
    });

    test('Windows names are safe to inline as SQL string literals', () => {
        Object.keys(WINDOWS_TIME_ZONES).forEach((name) => {
            expect(name).toMatch(/^[A-Za-z0-9 .()+-]+$/);
        });
    });

    test('rejects a zone with no Windows equivalent', () => {
        expect(() => getWindowsTimeZone('Antarctica/Troll')).toThrow(
            'has no Windows time zone equivalent',
        );
    });
});
