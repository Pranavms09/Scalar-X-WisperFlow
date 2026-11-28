// Points twa-manifest.json at a deployed Otter domain.
// Usage: node set-host.mjs <domain> [asset-base-url]
// asset-base-url defaults to https://<domain>; Bubblewrap downloads the icons and web manifest from it.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const [domain, assetBase = `https://${domain}`] = process.argv.slice(2);

// Domains that must never be built into the APK: the unconfigured placeholder, and the retired
// test deployment (a separate Worker and database, not the restaurant's system).
const REFUSED = new Set(['set-your-otter-domain.invalid', 'otter.myotter.workers.dev']);

if (!domain || domain.includes('/') || domain.includes(':') || !domain.includes('.')) {
  console.error('Give the bare domain of the deployed Otter Worker, for example: otter.your-team.workers.dev');
  process.exit(1);
}
if (REFUSED.has(domain.toLowerCase()) || domain.toLowerCase().endsWith('.invalid')) {
  console.error(`Refusing to build for ${domain}: set the domain of the restaurant's own Otter deployment.`);
  process.exit(1);
}

const file = join(dirname(fileURLToPath(import.meta.url)), 'twa-manifest.json');
const manifest = JSON.parse(readFileSync(file, 'utf8'));
manifest.host = domain;
manifest.startUrl = '/w/';
manifest.fullScopeUrl = `https://${domain}/w/`;
manifest.iconUrl = `${assetBase}/w/icons/icon-512.png`;
manifest.maskableIconUrl = `${assetBase}/w/icons/icon-512.png`;
manifest.webManifestUrl = `${assetBase}/w/manifest.webmanifest`;
writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
console.log(`twa-manifest.json now opens https://${domain}/w/`);
