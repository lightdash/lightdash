import { ForbiddenError, NotFoundError } from '@lightdash/common';
import { withChartTypeHint } from './savedChartRouter';

describe('withChartTypeHint', () => {
    test('answers every missing chart the same way, with a pointer to the API reference', () => {
        const answers = [
            new NotFoundError('Saved chart not found'),
            new NotFoundError('Space not found'),
        ].map(withChartTypeHint);
        answers.forEach((answer) => {
            expect(answer).toBeInstanceOf(NotFoundError);
            expect(answer).toMatchObject({
                statusCode: 404,
                message: 'Saved chart not found. Verify the type of chart.',
                data: {
                    documentationUrl:
                        'https://docs.lightdash.com/api-reference/v1/recipes#fetch-a-chart-using-the-api',
                },
            });
        });
    });

    test('leaves other errors as they are', () => {
        const error = new ForbiddenError();
        expect(withChartTypeHint(error)).toBe(error);
    });
});
