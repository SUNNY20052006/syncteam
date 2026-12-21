import { mkdir, writeFile, access, chmod } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareRenderEnvironment, inspectBrevo } from './render-config.mjs';

try {
  if (resolve('.') !== resolve(fileURLToPath(new URL('..', import.meta.url))))
    throw new Error('Run setup from the SyncTeam workspace.');
  const directory = resolve('.data/render');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') {
    const owner = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
    if (
      spawnSync('icacls', [directory, '/inheritance:r', '/grant:r', `${owner}:(OI)(CI)F`], {
        windowsHide: true,
        stdio: 'ignore',
      }).status !== 0
    )
      throw new Error('Could not restrict the private Render configuration directory.');
  } else await chmod(directory, 0o700);
  const envPath = resolve(directory, 'render.env'),
    codePath = resolve(directory, 'admin-setup-code.txt');
  for (const file of [envPath, codePath])
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      throw new Error(
        'Render setup already exists. Edit its private environment file; setup will not rotate or overwrite existing secrets.',
      );
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  let values;
  try {
    values = JSON.parse(input);
  } catch {
    throw new Error('Invalid setup input. Use configure-render.ps1 and its hidden prompts.');
  }
  const { env, code } = prepareRenderEnvironment(values);
  await inspectBrevo(env);
  await writeFile(codePath, code + '\n', { flag: 'wx', mode: 0o600 });
  await writeFile(
    envPath,
    Object.entries(env)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join('\n') + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    'Saved .data/render/render.env and the separate private owner enrollment code. No email was sent.',
  );
  console.log(
    'Import only render.env into Render. Keep admin-setup-code.txt local. The public origin comes from Render automatically.',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
