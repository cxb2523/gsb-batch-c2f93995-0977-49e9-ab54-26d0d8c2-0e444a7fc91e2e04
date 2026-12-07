// Serves the acceptance harness with a tiny middleware that captures the
// in-page report. Run with: node acceptance/server.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportFile = path.join(repoRoot, 'acceptance', 'last-report.json');
const port = Number(process.argv[2] || 5201);

const server = await createServer({
  configFile: false,
  root: repoRoot,
  server: { port, strictPort: true },
  plugins: [{
    name: 'acceptance-report-sink',
    configureServer(viteServer) {
      viteServer.middlewares.use('/__acceptance-report', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            fs.writeFileSync(reportFile, body, 'utf8');
          } catch (err) {
            console.error('failed to write report', err);
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'text/plain');
          res.end('ok');
        });
      });
    }
  }],
});

await server.listen();
console.log(`acceptance server ready on http://localhost:${port}/acceptance/`);
