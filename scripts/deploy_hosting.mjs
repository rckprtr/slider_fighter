#!/usr/bin/env node
/**
 * Reusable Firebase Hosting REST API (v1beta1) deployer for Slider Fighter.
 *
 * Uses `gcloud auth print-access-token` (never prints tokens), ensures the
 * target Hosting site exists, creates a version with MXLVL cache/iframe headers,
 * uploads gzipped blobs, finalizes the version, and publishes a release.
 *
 * Environment overrides:
 *   FIREBASE_PROJECT  (default: mxlvl-246900)
 *   FIREBASE_SITE     (default: slider-fighter-mxlvl)
 *   GCLOUD_ACCOUNT    (default: rick.e.porter@gmail.com)
 *   DIST_DIR          (default: ./dist)
 */

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const PROJECT_ID = process.env.FIREBASE_PROJECT || 'mxlvl-246900';
const SITE_ID = process.env.FIREBASE_SITE || 'slider-fighter-mxlvl';
const GCLOUD_ACCOUNT = process.env.GCLOUD_ACCOUNT || 'rick.e.porter@gmail.com';
const DIST_DIR = resolve(process.env.DIST_DIR || join(process.cwd(), 'dist'));
const API_BASE = 'https://firebasehosting.googleapis.com/v1beta1';

const HOSTING_CONFIG = {
  cleanUrls: true,
  trailingSlashBehavior: 'REMOVE',
  headers: [
    {
      glob: '/',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
      },
    },
    {
      glob: '**/*.html',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
      },
    },
    {
      glob: '/version.json',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
      },
    },
    {
      glob: '/assets/**',
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    },
  ],
};

function getAccessToken() {
  const args = ['gcloud', 'auth', 'print-access-token'];
  if (GCLOUD_ACCOUNT) {
    args.push(`--account=${GCLOUD_ACCOUNT}`);
  }
  const token = execSync(args.join(' '), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  if (!token) {
    throw new Error('Failed to obtain gcloud access token');
  }
  return token;
}

async function apiRequest(url, token, options = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    'x-goog-user-project': PROJECT_ID,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${options.method || 'GET'} ${url}: ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

async function ensureSiteExists(token) {
  const siteUrl = `${API_BASE}/projects/${PROJECT_ID}/sites/${SITE_ID}`;
  const checkRes = await fetch(siteUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-goog-user-project': PROJECT_ID,
    },
  });
  if (checkRes.ok) {
    console.log(`[deploy] Site exists: ${SITE_ID} (project: ${PROJECT_ID})`);
    return;
  }
  if (checkRes.status !== 404) {
    const body = await checkRes.text();
    throw new Error(`Failed checking site ${SITE_ID}: HTTP ${checkRes.status}: ${body}`);
  }
  console.log(`[deploy] Creating site ${SITE_ID} in project ${PROJECT_ID}...`);
  await apiRequest(
    `${API_BASE}/projects/${PROJECT_ID}/sites?siteId=${encodeURIComponent(SITE_ID)}`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
  );
  console.log(`[deploy] Created site ${SITE_ID}`);
}

function walkDist(dir, baseDir = dir) {
  const entries = readdirSync(dir);
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...walkDist(fullPath, baseDir));
    } else if (stat.isFile()) {
      const rel = relative(baseDir, fullPath).split(sep).join(posix.sep);
      files.push({ fullPath, webPath: `/${rel}` });
    }
  }
  return files;
}

async function main() {
  if (!existsSync(DIST_DIR)) {
    throw new Error(`Build directory not found: ${DIST_DIR}. Run "npm run build" first.`);
  }

  const token = getAccessToken();
  await ensureSiteExists(token);

  // 1. Collect & gzip files, compute SHA-256 of gzipped bytes
  const entries = walkDist(DIST_DIR);
  if (entries.length === 0) {
    throw new Error(`No files found in ${DIST_DIR}`);
  }

  const filesMap = {};
  const hashToGzip = new Map();
  for (const { fullPath, webPath } of entries) {
    const raw = readFileSync(fullPath);
    const gz = gzipSync(raw, { level: 9 });
    const hash = createHash('sha256').update(gz).digest('hex');
    filesMap[webPath] = hash;
    if (!hashToGzip.has(hash)) {
      hashToGzip.set(hash, gz);
    }
  }
  console.log(`[deploy] Prepared ${entries.length} files (${hashToGzip.size} unique blobs) from ${DIST_DIR}`);

  // 2. Create version with headers config
  const version = await apiRequest(`${API_BASE}/sites/${SITE_ID}/versions`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config: HOSTING_CONFIG }),
  });
  const versionName = version.name;
  console.log(`[deploy] Created version: ${versionName}`);

  // 3. Populate files
  const populate = await apiRequest(`${API_BASE}/${versionName}:populateFiles`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: filesMap }),
  });

  const requiredHashes = populate.uploadRequiredHashes || [];
  const uploadUrl = populate.uploadUrl;
  console.log(`[deploy] Uploading ${requiredHashes.length} required blobs...`);

  // 4. Upload required gzipped blobs (with small concurrency)
  const CONCURRENCY = 6;
  for (let i = 0; i < requiredHashes.length; i += CONCURRENCY) {
    const batch = requiredHashes.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (hash) => {
        const gz = hashToGzip.get(hash);
        if (!gz) {
          throw new Error(`Missing gzip buffer for hash ${hash}`);
        }
        const res = await fetch(`${uploadUrl}/${hash}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/octet-stream',
          },
          body: gz,
        });
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Upload failed for ${hash}: HTTP ${res.status}: ${text}`);
        }
      }),
    );
  }
  console.log(`[deploy] Uploaded ${requiredHashes.length} blobs`);

  // 5. Finalize version
  await apiRequest(`${API_BASE}/${versionName}?update_mask=status`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'FINALIZED' }),
  });
  console.log(`[deploy] Finalized version`);

  // 6. Create release
  let commitSha = 'local';
  try {
    commitSha = execSync('git rev-parse --short HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || 'local';
  } catch {
    // ignore
  }
  const release = await apiRequest(
    `${API_BASE}/sites/${SITE_ID}/releases?versionName=${encodeURIComponent(versionName)}`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Deploy slider-fighter (${commitSha})` }),
    },
  );

  console.log(`[deploy] Released: ${release.name}`);
  console.log(`[deploy] Live URL: https://${SITE_ID}.web.app`);
}

main().catch((err) => {
  console.error('[deploy] ERROR:', err.message || err);
  process.exit(1);
});
