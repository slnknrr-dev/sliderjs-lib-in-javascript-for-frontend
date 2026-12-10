// Build the single-file demo: DEMO.html with slider.js inlined → _site/index.html
// usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';

const TAG = '<script src="slider.js"></script>';
const js = readFileSync('slider.js', 'utf8');
const html = readFileSync('DEMO.html', 'utf8');

if (!html.includes(TAG)) throw new Error(`DEMO.html: ${TAG} not found`);
if (/<\/script/i.test(js)) throw new Error('slider.js must not contain "</script"');

let build = (process.env.GITHUB_SHA || '').slice(0, 7);
if (!build) {
  try { build = execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { build = 'local'; }
}

const out = html
  .replace(TAG, () => `<script id="sliderjs">\n${js}</script>`)
  .replace('{{BUILD}}', build);

mkdirSync('_site', { recursive: true });
writeFileSync('_site/index.html', out);
console.log(`_site/index.html  ${(out.length / 1024).toFixed(1)} KB  build ${build}`);
