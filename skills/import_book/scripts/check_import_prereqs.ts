/**
 * Preflight gate for book imports.
 * Verifies that the local app server is running with BOTH live ElevenLabs API
 * credentials (including public Voice Library search) AND real AWS S3
 * credentials (not the local s3_local emulator).
 *
 * Exits 0 only when both ElevenLabs and S3 are live; otherwise exits 1 with a
 * clear diagnostic message so imports are never attempted offline or with a
 * reduced local-only voice pool.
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

async function checkImportPrereqs(): Promise<void> {
  const errors: string[] = [];

  // 1. Verify local app server is reachable & real AWS S3 is configured (not s3_local emulator)
  let s3Configured = false;
  try {
    const healthRes = await fetch(`${BASE}/api/health`);
    if (!healthRes.ok) {
      errors.push(`Local server health check failed (${BASE}/api/health -> HTTP ${healthRes.status}).`);
    } else {
      const health = (await healthRes.json()) as { status?: string; s3Configured?: boolean };
      if (health.status !== 'ok') {
        errors.push(`Local server returned unexpected health status: ${JSON.stringify(health)}.`);
      }
      if (health.s3Configured !== true) {
        errors.push(
          'AWS S3 credentials are NOT active on the running server (s3Configured=false; server would fall back to local s3_local emulator). Set AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and AWS_S3_BUCKET_NAME.',
        );
      } else {
        s3Configured = true;
      }
    }
  } catch (err: any) {
    errors.push(
      `Local app server is not reachable at ${BASE} (${err?.message || err}). Start the server with ElevenLabs and AWS S3 credentials before importing.`,
    );
  }

  // 2. Verify real S3 read access to metadata/all_voice_assignments.json
  if (s3Configured) {
    try {
      const s3Res = await fetch(
        `${BASE}/api/s3/get?key=${encodeURIComponent('metadata/all_voice_assignments.json')}`,
      );
      if (!s3Res.ok) {
        errors.push(
          `S3 voice registry read failed (${BASE}/api/s3/get?key=metadata/all_voice_assignments.json -> HTTP ${s3Res.status}).`,
        );
      } else {
        const s3Json = await s3Res.json();
        if (!s3Json || typeof s3Json !== 'object') {
          errors.push('S3 metadata/all_voice_assignments.json did not return a valid JSON object.');
        }
      }
    } catch (err: any) {
      errors.push(`S3 connectivity check failed: ${err?.message || err}`);
    }
  }

  // 3. Verify live ElevenLabs account voices + public Voice Library search
  if (errors.length === 0 || s3Configured) {
    try {
      const voicesRes = await fetch(`${BASE}/api/tts/elevenlabs/voices`);
      if (!voicesRes.ok) {
        errors.push(
          `ElevenLabs account voices endpoint failed (${BASE}/api/tts/elevenlabs/voices -> HTTP ${voicesRes.status}). Ensure ELEVENLABS_API_KEY is configured.`,
        );
      } else {
        const data = (await voicesRes.json()) as { voices?: unknown[] };
        if (!Array.isArray(data.voices) || data.voices.length === 0) {
          errors.push('ElevenLabs /api/tts/elevenlabs/voices returned no voices.');
        }
      }
    } catch (err: any) {
      errors.push(`ElevenLabs voices check failed: ${err?.message || err}`);
    }

    try {
      const searchPayload = { accent: 'british', gender: 'male', pageSize: 5, page: 0 };
      const useIpc = fs.existsSync(IPC_SOCKET_PATH);
      const libRes = useIpc
        ? await postViaIpcSocket('/internal/tts/elevenlabs/search-library', searchPayload)
        : await fetch(`${BASE}/api/tts/elevenlabs/search-library`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(searchPayload),
          });
      if (!libRes.ok) {
        errors.push(
          `ElevenLabs Voice Library search failed (${useIpc ? 'local IPC' : `${BASE}/api/tts/elevenlabs/search-library`} -> HTTP ${libRes.status}).`,
        );
      } else {
        const data = (await libRes.json()) as { voices?: unknown[] };
        if (!Array.isArray(data.voices) || data.voices.length === 0) {
          errors.push('ElevenLabs Voice Library search returned 0 voices.');
        }
      }
    } catch (err: any) {
      errors.push(`ElevenLabs Voice Library check failed: ${err?.message || err}`);
    }
  }

  if (errors.length > 0) {
    console.error('IMPORT BLOCKED: Live ElevenLabs and AWS S3 credentials are required before importing books.');
    for (const msg of errors) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log(`OK: Live ElevenLabs Voice Library and real AWS S3 are active at ${BASE}. Import allowed.`);
}

checkImportPrereqs();
