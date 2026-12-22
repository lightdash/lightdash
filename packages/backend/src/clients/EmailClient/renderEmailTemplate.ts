import { once } from 'es-toolkit/compat';
import fs from 'fs';
import Handlebars from 'handlebars';
import path from 'path';

const templatesDir = path.join(__dirname, 'templates');

const getHandlebars = once(() => {
    const env = Handlebars.create();
    // For double-quoted attributes only: `=` is inert there, and literal URLs survive tools that copy hrefs undecoded.
    env.registerHelper(
        'attr',
        (value: string) =>
            new env.SafeString(
                env.escapeExpression(value).replaceAll('&#x3D;', '='),
            ),
    );
    fs.readdirSync(templatesDir)
        .filter((file) => file.startsWith('_') && file.endsWith('.html'))
        .forEach((file) => {
            env.registerPartial(
                path.basename(file, '.html'),
                fs.readFileSync(path.join(templatesDir, file), 'utf-8'),
            );
        });
    return env;
});

export const renderEmailTemplate = (
    template: string,
    context: Record<string, unknown>,
): string =>
    getHandlebars().compile(
        fs.readFileSync(path.join(templatesDir, `${template}.html`), 'utf-8'),
    )(context);
