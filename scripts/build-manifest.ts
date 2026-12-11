// Writes dist/manifest/manifest.xml: the development manifest with every
// https://localhost:3000 URL replaced by the production origin.
//
// npm run manifest:build -- --origin https://mail.contoso.com [--support-url url] [--version 1.0.0.0]

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildManifest, ManifestError, spaRedirectUri, validateOrigin } from './manifest.ts';

const SOURCE = fileURLToPath(new URL('../manifest/manifest.xml', import.meta.url));
const OUTPUT = fileURLToPath(new URL('../dist/manifest/manifest.xml', import.meta.url));

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string' },
      'support-url': { type: 'string' },
      version: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });

  const origin = validateOrigin(values.origin ?? process.env.PUBLIC_ORIGIN);
  const source = await readFile(SOURCE, 'utf8');
  const { xml, replaced, version } = buildManifest(source, {
    origin,
    supportUrl: values['support-url'],
    version: values.version,
  });
  await mkdir(path.dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, xml);

  const relative = path.relative(process.cwd(), OUTPUT).split(path.sep).join('/');
  console.log(`Wrote ${relative}
  origin:   ${origin} (${replaced} URLs replaced)
  version:  ${version}

Before distributing:
  - Add ${spaRedirectUri(origin)} as an SPA redirect URI on the JevMail Add-in Entra registration.
  - Keep the manifest <Id> unchanged across releases; a new Id installs as a different add-in.
  - Bump --version for each release you deploy to users.
  - Validate it: npx office-addin-manifest validate ${relative}`);
}

main().catch((error: unknown) => {
  console.error(
    error instanceof ManifestError || error instanceof TypeError ? error.message : error,
  );
  process.exitCode = 1;
});
