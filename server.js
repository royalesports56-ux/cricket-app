import dns from 'dns';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.disable('x-powered-by');

const ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'https://cricket-app-qjuw.onrender.com'
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  }

  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});


const DEFAULT_APP_PORT = Number(process.env.DEFAULT_APP_PORT) || 3000;
const ENV_PORT = Number(process.env.PORT);
const INITIAL_PORT =
  Number.isFinite(ENV_PORT) && ENV_PORT > 0 ? ENV_PORT : DEFAULT_APP_PORT;
const UPSTREAM_API = 'https://cricket-api-worker.royalesports56.workers.dev';
const UPSTREAM_TIMEOUT_MS = 28000;
const MAX_UPSTREAM_ATTEMPTS = 2;
const CACHE_MAX_ENTRIES = 100;
const STALE_CACHE_TTL_MS = 10 * 60 * 1000;
const INDEX_HTML_PATH = path.join(__dirname, 'index.html');
const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/README.md'
]);

let activeServer = null;
const upstreamCache = new Map();
const inFlightUpstream = new Map();

function getFreshTtlMs(upstreamPath) {
  return upstreamPath.startsWith('/live-matches') ? 4000 : 1000;
}

function setCachedResponse(upstreamPath, entry) {
  if (upstreamCache.has(upstreamPath)) {
    upstreamCache.delete(upstreamPath);
  } else if (upstreamCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = upstreamCache.keys().next().value;
    if (oldestKey !== undefined) upstreamCache.delete(oldestKey);
  }
  upstreamCache.set(upstreamPath, entry);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchUpstreamOnce(upstreamPath) {
  const upstreamResponse = await fetch(`${UPSTREAM_API}${upstreamPath}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'CreasePulse-Proxy/1.0'
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });

  const contentType =
    upstreamResponse.headers.get('content-type') || 'application/json; charset=utf-8';
  const body = await upstreamResponse.text();

  return {
    status: upstreamResponse.status,
    contentType,
    body
  };
}

async function fetchUpstreamWithResilience(upstreamPath) {
  const existing = inFlightUpstream.get(upstreamPath);
  if (existing) return existing;

  const task = (async () => {
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_UPSTREAM_ATTEMPTS; attempt += 1) {
      try {
        const result = await fetchUpstreamOnce(upstreamPath);
        if (result.status >= 500 && attempt < MAX_UPSTREAM_ATTEMPTS) {
          await sleep(400);
          continue;
        }
        if (result.status >= 200 && result.status < 300) {
          setCachedResponse(upstreamPath, {
            ...result,
            fetchedAt: Date.now()
          });
        }
        return result;
      } catch (error) {
        lastError = error;
        if (attempt < MAX_UPSTREAM_ATTEMPTS) {
          await sleep(400);
        }
      }
    }
    throw lastError;
  })().finally(() => {
    inFlightUpstream.delete(upstreamPath);
  });

  inFlightUpstream.set(upstreamPath, task);
  return task;
}

async function proxyCricketApi(upstreamPath, res) {
  const cached = upstreamCache.get(upstreamPath);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < getFreshTtlMs(upstreamPath)) {
    res.status(cached.status);
    res.set('Content-Type', cached.contentType);
    res.set('Cache-Control', 'no-store');
    return res.send(cached.body);
  }

  try {
    const result = await fetchUpstreamWithResilience(upstreamPath);
    if (result.status >= 500 && cached && now - cached.fetchedAt < STALE_CACHE_TTL_MS) {
      res.status(cached.status);
      res.set('Content-Type', cached.contentType);
      res.set('Cache-Control', 'no-store');
      return res.send(cached.body);
    }

    res.status(result.status);
    res.set('Content-Type', result.contentType);
    res.set('Cache-Control', 'no-store');
    return res.send(result.body);
  } catch (error) {
    if (cached && Date.now() - cached.fetchedAt < STALE_CACHE_TTL_MS) {
      res.status(cached.status);
      res.set('Content-Type', cached.contentType);
      res.set('Cache-Control', 'no-store');
      return res.send(cached.body);
    }

    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    console.warn(
      `Upstream proxy ${isTimeout ? 'timeout' : 'error'} for ${upstreamPath}:`,
      error?.message || String(error)
    );
    return res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'Cricket data upstream timed out'
        : 'Failed to reach cricket data upstream'
    });
  }
}

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/live-matches', (req, res) => {
  const queryIndex = req.originalUrl.indexOf('?');
  const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  return proxyCricketApi(`/live-matches${query}`, res);
});

app.get(/^\/matches\/([^/]+)\/(.+)$/, (req, res) => {
  const matchId = req.params[0];
  const subpath = req.params[1];

  if (
    !/^[a-zA-Z0-9_-]+$/.test(matchId) ||
    subpath.includes('..') ||
    !/^[a-zA-Z0-9/_-]+$/.test(subpath)
  ) {
    return res.status(400).json({ error: 'Invalid match path' });
  }

  const queryIndex = req.originalUrl.indexOf('?');
  const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  return proxyCricketApi(`/matches/${encodeURIComponent(matchId)}/${subpath}${query}`, res);
});

app.use((req, res, next) => {
  const segments = req.path.split('/').filter(Boolean);
  if (BLOCKED_FILES.has(req.path) || segments.some((segment) => segment.startsWith('.'))) {
    return res.status(404).end();
  }
  next();
});

app.use(express.static(__dirname));

app.use((_req, res) => {
  res.sendFile(INDEX_HTML_PATH, (error) => {
    if (error && !res.headersSent) {
      res.status(error.statusCode || 500).end();
    }
  });
});

function startServer(port) {
  const server = http.createServer(app);
  activeServer = server;
  server.once('listening', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
    fetchUpstreamWithResilience('/live-matches').catch(() => {
      // Ignore startup warm-up errors; request handler retries on demand
    });
  });
  server.once('error', (error) => {
    if (error?.code === 'EADDRINUSE' && port !== DEFAULT_APP_PORT) {
      console.warn(`Port ${port} is already in use; falling back to ${DEFAULT_APP_PORT}`);
      startServer(DEFAULT_APP_PORT);
      return;
    }
    console.error('Server startup error:', error);
    process.exit(1);
  });
  server.listen(port, '0.0.0.0');
}

function shutdown(signal) {
  console.log(`Received ${signal}; shutting down server...`);
  if (!activeServer) {
    process.exit(0);
  }
  activeServer.close(() => {
    process.exit(0);
  });
  setTimeout(() => {
    process.exit(0);
  }, 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer(INITIAL_PORT);
