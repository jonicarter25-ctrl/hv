// Assembles index.html from the pieces in src/. No dependencies: `node tools/build.mjs`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const video = readFileSync(join(root, 'src/tiny.mp4')).toString('base64');
const app = read('src/app.js').replace('__VIDEO_B64__', video);
// The QR library ends with a CommonJS/AMD export shim the page does not need.
const qr = read('src/vendor/qrcode.js');

const fill = (html, tag, body) => {
  if (!html.includes(tag)) throw new Error('missing placeholder ' + tag);
  if (body.includes('</script')) throw new Error(tag + ' contains a closing script tag');
  return html.replace(tag, () => body);
};

let html = read('src/page.html');
html = fill(html, '/*{{STYLE}}*/', read('src/style.css'));
html = fill(html, '/*{{QR}}*/', qr);
html = fill(html, '/*{{APP}}*/', app);
writeFileSync(join(root, 'index.html'), html);
console.log('index.html', (html.length / 1024).toFixed(1) + ' KB');
