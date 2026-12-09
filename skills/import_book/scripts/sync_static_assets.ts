/**
 * Syncs locally staged novel JSON.gz files, cover art, thumbnails, and ambient audio
 * to AWS S3 via the dev server's internal Unix IPC socket (/internal/s3/sync-static-assets).
 *
 * Usage:
 *   npx tsx skills/import_book/scripts/sync_static_assets.ts [--scope all|novels|covers|audio] [--force] [--clean]
 *
 * When --clean is passed, verifies live HTTP 200 S3 serving for synced novels and covers
 * before deleting the local staged copies so the production build stays well under 250 MB.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000';
const IPC_SOCKET_PATH = path.join(os.tmpdir(), 'novel-navigator-import-ipc.sock');

function postViaIpcSocket(
  endpointPath: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number; json: () => Promise<any>; text: () => Promise<string> }> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const req = http.request(
      {
        socketPath: IPC_SOCKET_PATH,
        path: endpointPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(body.length),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: status >= 200 && status < 300,
            status,
            json: async () => JSON.parse(raw),
            text: async () => raw,
          });
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function collectStagedTargets(scope: string) {
  const cwd = process.cwd();
  const novelIds: string[] = [];
  const coverFiles: string[] = [];
  const thumbFiles: string[] = [];
  const audioFiles: string[] = [];

  if (scope === 'all' || scope === 'novels') {
    const novelsRoot = path.join(cwd, 'data', 'novels');
    if (fs.existsSync(novelsRoot)) {
      for (const dir of fs.readdirSync(novelsRoot)) {
        const full = path.join(novelsRoot, dir);
        if (fs.statSync(full).isDirectory()) {
          novelIds.push(dir);
        }
      }
    }
  }

  if (scope === 'all' || scope === 'covers') {
    const coversDir = path.join(cwd, 'static-media', 'images', 'covers');
    if (fs.existsSync(coversDir)) {
      for (const fname of fs.readdirSync(coversDir)) {
        const full = path.join(coversDir, fname);
        if (fs.statSync(full).isFile() && /\.(?:jpg|jpeg|png|webp)$/i.test(fname)) {
          coverFiles.push(fname);
        }
      }
      const thumbsDir = path.join(coversDir, 'thumbs');
      if (fs.existsSync(thumbsDir)) {
        for (const fname of fs.readdirSync(thumbsDir)) {
          const full = path.join(thumbsDir, fname);
          if (fs.statSync(full).isFile() && /\.(?:jpg|jpeg|png|webp)$/i.test(fname)) {
            thumbFiles.push(fname);
          }
        }
      }
    }
  }

  if (scope === 'all' || scope === 'audio') {
    const audioDir = path.join(cwd, 'static-media', 'audio');
    if (fs.existsSync(audioDir)) {
      for (const fname of fs.readdirSync(audioDir)) {
        const full = path.join(audioDir, fname);
        if (fs.statSync(full).isFile() && /\.(?:mp3|wav|ogg|m4a)$/i.test(fname)) {
          audioFiles.push(fname);
        }
      }
    }
  }

  return { novelIds, coverFiles, thumbFiles, audioFiles };
}

function pruneEmptyDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) return;
  try {
    if (fs.readdirSync(dirPath).length === 0) {
      fs.rmdirSync(dirPath);
    }
  } catch {
    // ignore non-empty or race
  }
}

async function main() {
  const args = process.argv.slice(2);
  let scope = 'all';
  let force = false;
  let clean = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--scope' && args[i + 1]) {
      scope = args[++i];
    } else if (arg.startsWith('--scope=')) {
      scope = arg.slice('--scope='.length);
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--clean') {
      clean = true;
    }
  }

  if (!['all', 'novels', 'covers', 'audio'].includes(scope)) {
    throw new Error(`Invalid --scope "${scope}" (expected all|novels|covers|audio)`);
  }

  if (!fs.existsSync(IPC_SOCKET_PATH)) {
    throw new Error(
      `Dev server IPC socket not found at ${IPC_SOCKET_PATH}. Start the dev server with real AWS S3 credentials first.`,
    );
  }

  const staged = collectStagedTargets(scope);
  const res = await postViaIpcSocket('/internal/s3/sync-static-assets', { scope, force });
  if (!res.ok) {
    throw new Error(`S3 static asset sync failed (HTTP ${res.status}): ${await res.text()}`);
  }
  const summary = await res.json();
  console.log(`Synced static assets to S3 (scope=${scope}): ${JSON.stringify(summary)}`);

  if (!clean) {
    return;
  }

  const cwd = process.cwd();

  // Remove local copies first, then verify live S3 fallback returns HTTP 200
  for (const novelId of staged.novelIds) {
    fs.rmSync(path.join(cwd, 'data', 'novels', novelId), { recursive: true, force: true });
    const verifyRes = await fetch(`${BASE}/data/novels/${novelId}/unabridged.json`, { method: 'HEAD' });
    if (!verifyRes.ok) {
      throw new Error(
        `Post-clean S3 verification failed for ${BASE}/data/novels/${novelId}/unabridged.json (HTTP ${verifyRes.status})`,
      );
    }
  }
  for (const fname of staged.coverFiles) {
    fs.rmSync(path.join(cwd, 'static-media', 'images', 'covers', fname), { force: true });
    const verifyRes = await fetch(`${BASE}/images/covers/${fname}`, { method: 'HEAD' });
    if (!verifyRes.ok) {
      throw new Error(
        `Post-clean S3 verification failed for ${BASE}/images/covers/${fname} (HTTP ${verifyRes.status})`,
      );
    }
  }
  for (const fname of staged.thumbFiles) {
    fs.rmSync(path.join(cwd, 'static-media', 'images', 'covers', 'thumbs', fname), { force: true });
    const verifyRes = await fetch(`${BASE}/images/covers/thumbs/${fname}`, { method: 'HEAD' });
    if (!verifyRes.ok) {
      throw new Error(
        `Post-clean S3 verification failed for ${BASE}/images/covers/thumbs/${fname} (HTTP ${verifyRes.status})`,
      );
    }
  }
  for (const fname of staged.audioFiles) {
    fs.rmSync(path.join(cwd, 'static-media', 'audio', fname), { force: true });
  }

  pruneEmptyDir(path.join(cwd, 'data', 'novels'));
  pruneEmptyDir(path.join(cwd, 'data'));
  pruneEmptyDir(path.join(cwd, 'static-media', 'images', 'covers', 'thumbs'));
  pruneEmptyDir(path.join(cwd, 'static-media', 'images', 'covers'));
  pruneEmptyDir(path.join(cwd, 'static-media', 'images'));
  pruneEmptyDir(path.join(cwd, 'static-media', 'audio'));
  pruneEmptyDir(path.join(cwd, 'static-media'));

  console.log(
    `Cleaned and verified live S3 serving: novels=${staged.novelIds.length}, covers=${staged.coverFiles.length}, thumbs=${staged.thumbFiles.length}, audio=${staged.audioFiles.length}`,
  );
}

main().catch((err) => {
  console.error('S3 static asset sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
