import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { realKitProbe } from '../src/hooks/core/kit-command.mjs';
import type { KitRun, KitRunResult, KitSeam } from '../src/lib/kit-install.js';
import { tmpDir } from './helpers.js';

export interface FakeKit { seam: KitSeam; calls: KitRun[]; /** for each call: was the folder `.burhan` already there when the program started */ burhanThere: boolean[] }
const versionOf = (args: string[]): string => /burhan-kit@(\S+)$/.exec(args[args.length - 1] ?? '')?.[1] ?? '0.0.0';

/** A kit install that starts no program: it records every call, answers with `answer` (a failure, or a start that did not happen), and otherwise leaves in the project what the real
 *  package manager leaves (`node_modules/.bin/burhan`, or for `--prefix .burhan/kit` the private copy with a stub cli.js that prints `kit-stub <version>`). The probe reads the real files with a plain PATH. */
export function fakeKit(answer: Partial<KitRunResult> = {}): FakeKit {
  const calls: KitRun[] = [];
  const burhanThere: boolean[] = [];
  const run = (r: KitRun): KitRunResult => {
    calls.push(r);
    burhanThere.push(existsSync(join(r.cwd, '.burhan')));
    if (answer.error !== undefined || (answer.status !== undefined && answer.status !== 0) || answer.status === null) {
      if (r.args.includes('--prefix')) mkdirSync(join(r.cwd, '.burhan', 'kit'), { recursive: true }); // the real npm creates the prefix folder before it reaches the registry
      return { status: null, output: '', ...answer };
    }
    const exe = (dir: string): void => { mkdirSync(dir, { recursive: true }); const name = process.platform === 'win32' ? 'burhan.cmd' : 'burhan'; writeFileSync(join(dir, name), process.platform === 'win32' ? '@echo off\r\n' : '#!/bin/sh\n'); chmodSync(join(dir, name), 0o755); };
    if (r.args.includes('--prefix')) {
      const kit = join(r.cwd, '.burhan', 'kit', 'node_modules');
      exe(join(kit, '.bin'));
      mkdirSync(join(kit, 'burhan-kit', 'dist'), { recursive: true });
      writeFileSync(join(kit, 'burhan-kit', 'dist', 'cli.js'), `console.log('kit-stub ${versionOf(r.args)}');\n`);
      writeFileSync(join(kit, 'burhan-kit', 'package.json'), JSON.stringify({ name: 'burhan-kit', version: versionOf(r.args) }));
    } else exe(join(r.cwd, 'node_modules', '.bin'));
    return { status: 0, output: 'added 1 package' };
  };
  return { seam: { probe: realKitProbe({ PATH: tmpDir('burhan-kitrun-path-') }), run }, calls, burhanThere };
}
