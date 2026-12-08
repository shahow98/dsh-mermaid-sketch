/**
 * Host half: serve the browser runtime and the inlined font stylesheet.
 *
 * The runtime bundles Mermaid and is several megabytes, so it is a separate,
 * immutably cached asset fetched only when a diagram first appears. The client
 * half references it through a content-hash query, which makes a long max-age
 * safe: rebuilt bytes get a new URL.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const name = 'dsh-mermaid-sketch';

const here = dirname(fileURLToPath(import.meta.url));
const PREFIX = '/dsh-mermaid-sketch';

const ASSETS = {
  [`${PREFIX}/mermaid-sketch-runtime.js`]: { file: 'mermaid-sketch-runtime.js', type: 'text/javascript; charset=utf-8' },
  // Xiaolai GB2312 subset (~1.4 MB). Served rather than inlined so Latin-only
  // diagrams never download it; browsers fetch a face only when a glyph needs it.
  [`${PREFIX}/mermaid-sketch-cjk.woff2`]: { file: 'mermaid-sketch-cjk.woff2', type: 'font/woff2' },
};

export const inject = ['webServer'];

export async function apply(ctx) {
  const logger = ctx.logger?.('dsh-mermaid-sketch') ?? console;

  for (const [path, asset] of Object.entries(ASSETS)) {
    ctx.effect(
      () =>
        ctx.webServer.register({
          kind: 'exact',
          path,
          handler: async (req, res) => {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.writeHead(405, { allow: 'GET, HEAD' });
              res.end();
              return;
            }
            try {
              const body = await readFile(join(here, asset.file));

              // Range support: browsers may resume or partially revalidate a font.
              const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
              if (range && req.method === 'GET') {
                const total = body.length;
                let start = range[1] === '' ? NaN : Number(range[1]);
                let end = range[2] === '' ? NaN : Number(range[2]);
                if (Number.isNaN(start)) {
                  start = Math.max(0, total - (Number.isNaN(end) ? 0 : end));
                  end = total - 1;
                } else if (Number.isNaN(end)) {
                  end = total - 1;
                }
                if (start <= end && start < total) {
                  end = Math.min(end, total - 1);
                  const slice = body.subarray(start, end + 1);
                  res.writeHead(206, {
                    'content-type': asset.type,
                    'content-range': `bytes ${start}-${end}/${total}`,
                    'accept-ranges': 'bytes',
                    'cache-control': 'public, max-age=31536000, immutable',
                    'content-length': String(slice.length),
                  });
                  res.end(slice);
                  return;
                }
              }

              res.writeHead(200, {
                'content-type': asset.type,
                // Content-addressed by the ?rev= the client supplies, so this is
                // safe and saves a refetch on every page load.
                'cache-control': 'public, max-age=31536000, immutable',
                'content-length': String(body.length),
                'accept-ranges': 'bytes',
              });
              if (req.method === 'HEAD') res.end();
              else res.end(body);
            } catch (error) {
              logger.warn?.(`failed to serve ${path}: ${error?.message ?? error}`);
              res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
              res.end('Not found');
            }
          },
        }),
      `dsh-mermaid-sketch: serve ${path}`,
    );
  }
}
