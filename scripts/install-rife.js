// Optional: download RIFE for hybrid mode from the official GitHub release (about 430 MB, 430 MB more unpacked).
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { findRife, ROOT, run } from '../src/pipeline.js';

const TAG = '20221029';
const SHA256 = { windows: 'd8e4d772d26cd8006ef0ad0bc82eb191b53c68677d1ae2f42506d74cbbbea606' };
const os = { win32: 'windows', darwin: 'macos', linux: 'ubuntu' }[process.platform];

if (findRife()) { console.log(`RIFE is already installed: ${findRife()}`); process.exit(0); }
if (!os) { console.error('No RIFE build exists for this system. Vector mode works without it.'); process.exit(1); }

const dir = join(ROOT, 'vendor', 'rife'), zip = join(ROOT, 'vendor', 'rife.zip');
mkdirSync(dir, { recursive: true });
try {
  const url = `https://github.com/nihui/rife-ncnn-vulkan/releases/download/${TAG}/rife-ncnn-vulkan-${TAG}-${os}.zip`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(900_000) });
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  const hash = createHash('sha256');
  await pipeline(createReadStream(zip), hash);
  const got = hash.digest('hex');
  if (SHA256[os] && got !== SHA256[os]) throw new Error(`checksum mismatch, refusing to unpack (got ${got})`);
  if (!SHA256[os]) console.log(`No known checksum for ${os}; this file is ${got}`);
  if (os === 'windows') await run(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dir]);
  else await run('unzip', ['-q', '-o', zip, '-d', dir]);
  const exe = join(dir, `rife-ncnn-vulkan-${TAG}-${os}`, os === 'windows' ? 'rife-ncnn-vulkan.exe' : 'rife-ncnn-vulkan');
  if (!existsSync(exe)) throw new Error('the archive did not contain the expected program');
  if (os !== 'windows') await chmod(exe, 0o755);
  console.log(`Installed: ${exe}`);
} catch (err) {
  console.error(`RIFE was not installed: ${err.message}\nVector mode works without it.`);
  process.exitCode = 1;
} finally {
  await rm(zip, { force: true });
}
