/** Is the kit command found without the network? One pure answer for `setup`, `doctor` and the session-start hook.
 *  The file system, the environment and the platform are passed in, so a test needs no particular PATH and the hook needs no `src/lib`.
 *  Found = `node_modules/.bin/burhan` in the project (`burhan.cmd` or `burhan.exe` on Windows), or the same file in the project's private copy
 *  `.burhan/kit/node_modules/.bin`, or a runnable `burhan` in an absolute folder of PATH that is not one of npx's own temporary installs (a folder with an `_npx`
 *  segment: npx puts the copy it just downloaded on PATH, and that copy is gone by the next session).
 *  An empty or relative PATH entry means the current folder and is not trusted. This file only looks: it never starts a program (the install step is `src/lib/kit-install.ts`, run from the CLI the person typed). */
import { accessSync, constants, statSync } from 'node:fs';
import { posix, win32 } from 'node:path';

export interface KitProbe {
  /** a regular file (a link to one counts) */
  isFile(path: string): boolean;
  /** a regular file the person can run (on Windows: any file, the name decides) */
  isRunnable(path: string): boolean;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
}

export function realKitProbe(env: Record<string, string | undefined> = process.env, platform: NodeJS.Platform = process.platform): KitProbe {
  const isFile = (p: string): boolean => { try { return statSync(p).isFile(); } catch { return false; } };
  const isRunnable = (p: string): boolean => {
    if (!isFile(p)) return false;
    if (platform === 'win32') return true;
    try { accessSync(p, constants.X_OK); return true; } catch { return false; }
  };
  return { isFile, isRunnable, env, platform };
}

/** The private copy of the kit, relative to the project: where `init` installs it when the project has no `package.json`. */
export const PRIVATE_KIT = '.burhan/kit';
export const PRIVATE_CLI = `${PRIVATE_KIT}/node_modules/burhan-kit/dist/cli.js`;

/** True when a PATH folder is one of npx's temporary installs: a folder with an `_npx` segment (npm keeps them under `<npm cache>/_npx/<hash>/`). Windows paths use either separator. */
function inNpx(dir: string, platform: NodeJS.Platform): boolean {
  return dir.split(platform === 'win32' ? /[\\/]+/ : '/').includes('_npx');
}

/** True when the kit command runs without the network. */
export function kitFound(project: string, p: KitProbe): boolean {
  const path = p.platform === 'win32' ? win32 : posix;
  const names = p.platform === 'win32' ? ['burhan.cmd', 'burhan.exe'] : ['burhan'];
  const has = (dir: string): boolean => names.some((n) => p.isRunnable(path.join(dir, n)));
  if (has(path.join(project, 'node_modules', '.bin'))) return true;
  if (has(path.join(project, ...PRIVATE_KIT.split('/'), 'node_modules', '.bin'))) return true;
  const raw = p.env.PATH ?? p.env.Path ?? '';
  return raw.split(path.delimiter).some((dir) => dir !== '' && path.isAbsolute(dir) && !inNpx(dir, p.platform) && has(dir));
}

/** The command that runs the kit in this project without the network: the project's own install through `npx burhan-kit`, or, when the private copy is what is there, its launcher
 *  (the same text on every OS). With neither it is `npx burhan-kit`, which downloads the package and is the command the install step then makes unnecessary.
 *  The default launcher path is relative to the project: it is the text of the committed Kit command row of bindings.md, shared with the team. `absolute: true` is for text printed to the
 *  agent in one session (it may run from a sub-folder): the launcher is then the absolute path, in double quotes when it has a space. */
export function kitCommand(project: string, p: KitProbe, o: { absolute?: boolean } = {}): string {
  const path = p.platform === 'win32' ? win32 : posix;
  const names = p.platform === 'win32' ? ['burhan.cmd', 'burhan.exe'] : ['burhan'];
  const own = names.some((n) => p.isRunnable(path.join(project, 'node_modules', '.bin', n)));
  if (own || !p.isFile(path.join(project, ...PRIVATE_CLI.split('/')))) return 'npx burhan-kit';
  return privateLauncher(project, p.platform, o.absolute === true);
}

/** `node <launcher of the private copy>`: relative to the project (the default) or absolute, in double quotes when the path has a space. */
export function privateLauncher(project: string, platform: NodeJS.Platform, absolute: boolean): string {
  if (!absolute) return `node ${PRIVATE_CLI}`;
  const full = (platform === 'win32' ? win32 : posix).resolve(project, ...PRIVATE_CLI.split('/'));
  return `node ${/\s/.test(full) ? `"${full}"` : full}`;
}

/** The one command that installs the kit: as a devDependency when the project has a package.json, as a private copy in `.burhan/kit/` otherwise (nothing machine-wide). `version` null: no `@` part.
 *  `burhan init --apply` runs the same command through its own package manager detection (`src/lib/kit-install.ts`); this text is what `doctor`, `setup` and the session-start hook print. */
export function kitInstallCommand(hasPackageJson: boolean, version: string | null): string {
  const spec = `burhan-kit${version === null ? '' : `@${version}`}`;
  return hasPackageJson ? `npm i -D ${spec}` : `npm i --prefix ${PRIVATE_KIT} ${spec}`;
}

/** null when the kit command is found; otherwise the install command to print. */
export function kitMissing(project: string, p: KitProbe, version: string | null): string | null {
  if (kitFound(project, p)) return null;
  const path = p.platform === 'win32' ? win32 : posix;
  return kitInstallCommand(p.isFile(path.join(project, 'package.json')), version);
}
