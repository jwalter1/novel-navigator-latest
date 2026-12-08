import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  assignBestElevenLabsVoicesForNovel,
  ElevenLabsLibraryVoice,
} from '../../../src/lib/voiceMatcher';
import { NOVELS_METADATA } from '../../../src/data/novels/metadata';
import { NOVEL_VOICE_ASSIGNMENTS } from '../../../src/data/voiceAssignments';

const BASE = process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000';
const IPC_SOCKET_PATH = path.join(os.tmpdir(), 'novel-navigator-import-ipc.sock');
const VALID_ELEVENLABS_ID_RE = /^[A-Za-z0-9]{15,}$/;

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

async function searchLibrary(
  body: Record<string, any>,
): Promise<ElevenLabsLibraryVoice[]> {
  const payload = { pageSize: 100, ...body };
  const res = fs.existsSync(IPC_SOCKET_PATH)
    ? await postViaIpcSocket('/internal/tts/elevenlabs/search-library', payload)
    : await fetch(`${BASE}/api/tts/elevenlabs/search-library`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.voices) ? data.voices : [];
}

async function harvestVoiceLibraryPool(): Promise<ElevenLabsLibraryVoice[]> {
  const myRes = await fetch(`${BASE}/api/tts/elevenlabs/voices`);
  if (!myRes.ok) {
    throw new Error(`Failed to fetch account ElevenLabs voices: ${myRes.status}`);
  }
  const myData = await myRes.json();
  const myVoices: ElevenLabsLibraryVoice[] = myData.voices || [];

  const poolMap = new Map<string, ElevenLabsLibraryVoice>();
  for (const v of myVoices) {
    if (v.voice_id) poolMap.set(v.voice_id, v);
  }

  const slices: Array<Record<string, any>> = [
    { accent: 'british', gender: 'male', age: 'young', page: 0 },
    { accent: 'british', gender: 'male', age: 'middle_aged', page: 0 },
    { accent: 'british', gender: 'male', age: 'old', page: 0 },
    { accent: 'british', gender: 'female', age: 'young', page: 0 },
    { accent: 'british', gender: 'female', age: 'middle_aged', page: 0 },
    { accent: 'british', gender: 'female', age: 'old', page: 0 },
    { accent: 'american', gender: 'male', age: 'young', page: 0 },
    { accent: 'american', gender: 'male', age: 'middle_aged', page: 0 },
    { accent: 'american', gender: 'male', age: 'old', page: 0 },
    { accent: 'american', gender: 'female', age: 'young', page: 0 },
    { accent: 'american', gender: 'female', age: 'middle_aged', page: 0 },
    { accent: 'american', gender: 'female', age: 'old', page: 0 },
    { accent: 'russian', gender: 'male', page: 0 },
    { accent: 'russian', gender: 'female', page: 0 },
    { accent: 'german', gender: 'male', page: 0 },
    { accent: 'german', gender: 'female', page: 0 },
    { accent: 'french', gender: 'male', page: 0 },
    { accent: 'french', gender: 'female', page: 0 },
    { accent: 'spanish', gender: 'male', page: 0 },
    { accent: 'spanish', gender: 'female', page: 0 },
    { accent: 'italian', gender: 'male', page: 0 },
    { accent: 'italian', gender: 'female', page: 0 },
    { accent: 'irish', gender: 'male', page: 0 },
    { accent: 'irish', gender: 'female', page: 0 },
    { accent: 'scottish', gender: 'male', page: 0 },
    { accent: 'scottish', gender: 'female', page: 0 },
    { accent: 'indian', gender: 'male', page: 0 },
    { accent: 'indian', gender: 'female', page: 0 },
    { search: 'narrator audiobook', gender: 'male', page: 0 },
    { search: 'narrator audiobook', gender: 'female', page: 0 },
    { search: 'fantasy character', gender: 'male', page: 0 },
    { search: 'fantasy character', gender: 'female', page: 0 },
  ];

  for (let i = 0; i < slices.length; i += 6) {
    const batch = slices.slice(i, i + 6);
    const results = await Promise.all(batch.map((s) => searchLibrary(s)));
    for (const list of results) {
      for (const v of list) {
        if (v.voice_id && !poolMap.has(v.voice_id)) {
          poolMap.set(v.voice_id, v);
        }
      }
    }
  }

  return Array.from(poolMap.values());
}

async function assignVoicesForBook(bookId: string) {
  const candidates = [
    path.resolve(process.cwd(), `data/novels/${bookId}/characters.json`),
    path.resolve(process.cwd(), `data/novels/${bookId}/characters.json.gz`),
    path.resolve(process.cwd(), `public/data/novels/${bookId}/characters.json`),
  ];
  const charsPath = candidates.find((p) => fs.existsSync(p));
  if (!charsPath) {
    throw new Error(`Missing characters.json(.gz) for "${bookId}"`);
  }
  const isGzipped = charsPath.endsWith('.gz');

  const characters: Record<string, any> = JSON.parse(
    isGzipped
      ? zlib.gunzipSync(fs.readFileSync(charsPath)).toString('utf-8')
      : fs.readFileSync(charsPath, 'utf-8'),
  );
  const metadata = NOVELS_METADATA.find((m) => m.id === bookId) || { id: bookId };

  // Require real AWS S3 (never silently write into the local s3_local emulator)
  const healthRes = await fetch(`${BASE}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`Local server health check failed (${BASE}/api/health -> ${healthRes.status})`);
  }
  const health = (await healthRes.json()) as { status?: string; s3Configured?: boolean };
  if (health.s3Configured !== true) {
    throw new Error(
      `Refusing to assign voices without real AWS S3 credentials (${BASE}/api/health returned s3Configured=${health.s3Configured}).`,
    );
  }

  console.log(`Harvesting ElevenLabs Voice Library pool via ${BASE}...`);
  const libraryVoices = await harvestVoiceLibraryPool();
  const voiceNameById = new Map<string, string>(
    libraryVoices.map((v) => [v.voice_id, v.name]),
  );
  console.log(`Loaded ${libraryVoices.length} unique ElevenLabs voices.`);

  // Load current S3 catalog voice assignments so we preserve all other books and
  // account for cross-novel voice diversity.
  const s3AllRes = await fetch(
    `${BASE}/api/s3/get?key=${encodeURIComponent('metadata/all_voice_assignments.json')}`,
  );
  if (!s3AllRes.ok) {
    throw new Error(
      `Failed to read S3 metadata/all_voice_assignments.json (${s3AllRes.status}). Verify AWS S3 credentials and bucket access.`,
    );
  }
  const s3All: Record<string, Record<string, any>> = await s3AllRes.json();

  const globalUsageCounts = new Map<string, number>();
  for (const [otherNovelId, map] of Object.entries(s3All)) {
    if (otherNovelId === bookId || !map || typeof map !== 'object') continue;
    for (const entry of Object.values(map)) {
      const vid = typeof entry === 'string' ? entry : entry?.voiceId;
      if (typeof vid === 'string' && VALID_ELEVENLABS_ID_RE.test(vid)) {
        globalUsageCounts.set(vid, (globalUsageCounts.get(vid) || 0) + 1);
      }
    }
  }

  // Strictly preserve existing valid ElevenLabs assignments for this book
  const existingAssignments: Record<string, string> = {};
  for (const [charId, charObj] of Object.entries(characters)) {
    if (
      typeof charObj?.voiceId === 'string' &&
      VALID_ELEVENLABS_ID_RE.test(charObj.voiceId)
    ) {
      existingAssignments[charId] = charObj.voiceId;
    }
  }
  const staticMap =
    (NOVEL_VOICE_ASSIGNMENTS as Record<string, Record<string, any>>)[bookId] || {};
  for (const [charId, entry] of Object.entries(staticMap)) {
    if (typeof entry?.voiceId === 'string' && VALID_ELEVENLABS_ID_RE.test(entry.voiceId)) {
      existingAssignments[charId] = entry.voiceId;
    }
  }
  const s3BookMap = s3All[bookId] || {};
  for (const [charId, entry] of Object.entries(s3BookMap)) {
    const vid = typeof entry === 'string' ? entry : entry?.voiceId;
    if (typeof vid === 'string' && VALID_ELEVENLABS_ID_RE.test(vid)) {
      existingAssignments[charId] = vid;
    }
  }

  const result = assignBestElevenLabsVoicesForNovel({
    novelId: bookId,
    metadata,
    characters,
    existingAssignments,
    libraryVoices,
    includeNarrator: true,
    globalUsageCounts,
  });

  const nowIso = new Date().toISOString();

  // Write voiceId, voiceName, and voiceProvider to characters.json
  for (const [charId, charObj] of Object.entries(characters)) {
    const assignedId = result.assignments[charId];
    if (!assignedId) {
      throw new Error(`No ElevenLabs voice assigned for "${bookId}:${charId}"`);
    }
    const assignedName =
      voiceNameById.get(assignedId) ||
      charObj.voiceName ||
      s3BookMap[charId]?.voiceName ||
      'ElevenLabs Voice';
    charObj.voiceId = assignedId;
    charObj.voiceName = assignedName;
    charObj.voiceProvider = 'ElevenLabs';
  }
  const serialized = JSON.stringify(characters, null, 2) + '\n';
  if (isGzipped) {
    fs.writeFileSync(charsPath, zlib.gzipSync(Buffer.from(serialized, 'utf-8'), { level: 9 }));
  } else {
    fs.writeFileSync(charsPath, serialized, 'utf-8');
  }

  // Merge into S3 metadata/all_voice_assignments.json without disturbing other books
  const nextBookAssignments: Record<string, any> = { ...s3BookMap };
  for (const [charId, assignedId] of Object.entries(result.assignments)) {
    const prev = s3BookMap[charId];
    const prevVid = typeof prev === 'string' ? prev : prev?.voiceId;
    const assignedName =
      voiceNameById.get(assignedId) ||
      characters[charId]?.voiceName ||
      prev?.voiceName ||
      'ElevenLabs Voice';
    if (prev && typeof prev === 'object' && prevVid === assignedId) {
      nextBookAssignments[charId] = {
        ...prev,
        voiceId: assignedId,
        voiceName: prev.voiceName || assignedName,
      };
    } else {
      nextBookAssignments[charId] = {
        voiceId: assignedId,
        voiceName: assignedName,
        updatedAt: nowIso,
      };
    }
  }

  const updatedS3All = {
    ...s3All,
    [bookId]: nextBookAssignments,
  };

  const putRes = fs.existsSync(IPC_SOCKET_PATH)
    ? await postViaIpcSocket('/internal/s3/voice-registry', updatedS3All)
    : await fetch(`${BASE}/api/s3/put-object-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: 'metadata/all_voice_assignments.json',
          data: updatedS3All,
          contentType: 'application/json',
        }),
      });
  if (!putRes.ok) {
    throw new Error(
      `Failed to sync metadata/all_voice_assignments.json to S3 (${putRes.status}): ${await putRes.text()}`,
    );
  }

  console.log(
    `Assigned ElevenLabs Voice Library voices for "${bookId}": preserved=${result.preservedCount}, newlyAssigned=${result.assignedCount}`,
  );
  for (const [charId, info] of Object.entries(result.newlyAssigned)) {
    const label = characters[charId]?.name || charId;
    console.log(`  + ${label} (${charId}) -> ${info.voiceName} (${info.voiceId})`);
  }
}

async function main() {
  const bookId = process.argv[2];
  if (!bookId) {
    console.error(
      'Usage: npx tsx skills/import_book/scripts/assign_voices.ts <book-id>',
    );
    process.exit(1);
  }
  await assignVoicesForBook(bookId);
}

main().catch((err) => {
  console.error('Voice assignment failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
