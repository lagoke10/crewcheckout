import { build } from 'esbuild'
import { writeFileSync, readFileSync } from 'node:fs'
const out = await build({
  stdin: {
    contents:
      'import {createRoot} from "react-dom/client"; import "./app/styles.css"; import Checkout from "./app/checkout"; createRoot(document.getElementById("app")).render(<Checkout offline/>);',
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  jsx: 'automatic',
  bundle: true,
  minify: true,
  write: false,
  outdir: 'out',
  loader: { '.webp': 'dataurl', '.woff2': 'dataurl' },
  plugins: [
    {
      name: 'offline',
      setup(b) {
        b.onResolve({ filter: /^@stellar\// }, ({ path }) => ({
          path,
          namespace: 'offline',
        }))
        // Passkey helpers import Keypair at startup. Block its use on demand.
        b.onLoad({ filter: /.*/, namespace: 'offline' }, ({ path }) => ({
          contents:
            path === '@stellar/stellar-sdk/base'
              ? 'export const Keypair = { fromRawEd25519Seed() { throw Error("Use the full app for wallet access") } }'
              : 'throw Error("Use the full app for wallet access")',
        }))
      },
    },
  ],
})
const file = (ext) => out.outputFiles.find((f) => f.path.endsWith(ext)).text
const notices =
  readFileSync(
    'node_modules/@fontsource/instrument-serif/LICENSE',
    'utf8',
  ).replaceAll('--', '—') +
  ['inter', 'manrope']
    .map((n) =>
      readFileSync(
        'node_modules/@fontsource-variable/' + n + '/LICENSE',
        'utf8',
      ),
    )
    .join('\n')
    .replaceAll('--', '—')
writeFileSync(
  'CrewCheckout-Preview.html',
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CrewCheckout • Preview</title><style>' +
    file('.css') +
    '</style></head><body><div id="app"></div><script>' +
    file('.js').replace(/<\/script/gi, '<\\/script') +
    '</script><!--' +
    notices +
    '--></body></html>',
)
