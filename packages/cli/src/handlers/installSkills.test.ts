import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getVersionWithSkills } from './installSkills';

describe('getVersionWithSkills', () => {
    let tmpHome: string;
    let tmpCwd: string;

    beforeEach(() => {
        tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-skills-home-'));
        tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-skills-cwd-'));
        jest.spyOn(os, 'homedir').mockReturnValue(tmpHome);
        jest.spyOn(process, 'cwd').mockReturnValue(tmpCwd);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(tmpHome, { recursive: true, force: true });
        fs.rmSync(tmpCwd, { recursive: true, force: true });
    });

    it('skips broken symlinks in agent skills directories without throwing', () => {
        const skillsDir = path.join(tmpHome, '.claude', 'skills');
        fs.mkdirSync(skillsDir, { recursive: true });
        fs.symlinkSync('/nonexistent/target/skill', path.join(skillsDir, 'broken-skill'));

        const validDir = path.join(skillsDir, 'valid-skill');
        fs.mkdirSync(validDir, { recursive: true });
        fs.writeFileSync(
            path.join(validDir, '.lightdash-skill.json'),
            JSON.stringify({ version: '0.1.0' }),
        );

        const output = getVersionWithSkills();
        expect(output).toContain('valid-skill');
        expect(output).not.toContain('broken-skill');
    });
});
