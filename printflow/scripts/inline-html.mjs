// Gera a demo em um único arquivo HTML, sem dependências de servidor.
// Uso: npm run build:html  →  dist-html/printflow-demo.html
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-html/build/assets';
const files = readdirSync(dir);
const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n').replace(/<\/script/gi, '<\\/script');
const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n').replace(/<\/style/gi, '<\\/style');
const favicon = 'data:image/svg+xml,' + encodeURIComponent(readFileSync('public/favicon.svg', 'utf8'));

const head = `<title>PrintFlow</title>
<meta name="theme-color" content="#2563EB" />
<link rel="icon" href="${favicon}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
<style>${css}</style>`;
const body = `<div id="root"></div>\n<script type="module">${js}</script>`;

// Documento completo: abre com duplo clique (file://)
writeFileSync('dist-html/printflow-demo.html', `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`);
rmSync('dist-html/build', { recursive: true, force: true });
console.log('dist-html/printflow-demo.html', (readFileSync('dist-html/printflow-demo.html').length / 1024).toFixed(0), 'KB');
