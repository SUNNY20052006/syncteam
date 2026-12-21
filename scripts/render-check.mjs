import { checkRenderEnvironment, inspectBrevo } from './render-config.mjs';
import { pathToFileURL } from 'node:url';

export async function requireRenderEnvironment(env = process.env) {
  const { errors } = checkRenderEnvironment(env);
  if (errors.length) throw new Error(errors.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await requireRenderEnvironment();
    if (process.argv.includes('--brevo'))
      console.log(JSON.stringify(await inspectBrevo(process.env)));
    console.log(
      'Render configuration passed. Atlas connectivity, inbox delivery and hosted latency still need live verification.',
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
