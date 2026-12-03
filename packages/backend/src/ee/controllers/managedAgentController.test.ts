import { readFileSync } from 'node:fs';
import path from 'node:path';

const source = readFileSync(
    path.join(__dirname, 'managedAgentController.ts'),
    'utf8',
);

const middlewaresBefore = (route: string): string => {
    const routeIndex = source.indexOf(route);
    const middlewaresIndex = source.lastIndexOf('@Middlewares(', routeIndex);
    return source.slice(middlewaresIndex, routeIndex);
};

describe('ManagedAgentController', () => {
    test.each([
        "@Patch('/settings')",
        "@Post('/run')",
        "@Post('/actions/{actionUuid}/reverse')",
    ])('%s is refused in the demo', (route) => {
        expect(source).toContain(route);
        expect(middlewaresBefore(route)).toContain('unauthorisedInDemo');
    });

    test.each([
        "@Get('/runtime')",
        "@Get('/settings')",
        "@Get('/runs/latest')",
        "@Get('/runs')",
        "@Get('/actions')",
    ])('%s stays open in the demo', (route) => {
        expect(source).toContain(route);
        expect(middlewaresBefore(route)).not.toContain('unauthorisedInDemo');
    });
});
