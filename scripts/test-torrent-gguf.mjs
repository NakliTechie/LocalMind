// Node proof for the TORRENT-GGUF helpers (index.html): magnet and .torrent URL parsing, base32 info hashes,
// choosing the model file inside a torrent, and the progress line. The download itself (WebTorrent over WebRTC
// and web seeds into OPFS) needs a browser; it was checked by hand in Chrome.
// Run: node scripts/test-torrent-gguf.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const src = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const block = /\/\/ TORRENT-GGUF[\s\S]*?\/\/ END TORRENT-GGUF/.exec(src);
assert.ok(block, 'TORRENT-GGUF block missing from index.html');
const { parseTorrentInput, pickTorrentGguf, torrentStatusLine, base32ToHex, TORRENT_WEBRTC_TRACKERS } =
  new Function(block[0] + '\nreturn { parseTorrentInput, pickTorrentGguf, torrentStatusLine, base32ToHex, TORRENT_WEBRTC_TRACKERS };')();

// 1. Magnet links: hex and base32 info hashes, name, trackers, web seeds.
const hex = 'c9e15763f722f23e98a29decdfae341b98d53056';
const m = parseTorrentInput(`magnet:?xt=urn:btih:${hex.toUpperCase()}&dn=LFM2.5-230M-Q5_K_M.gguf&tr=wss%3A%2F%2Ftracker.webtorrent.dev&ws=https%3A%2F%2Fhuggingface.co%2Fx.gguf`);
assert.deepEqual(m, { kind: 'magnet', infoHash: hex, name: 'LFM2.5-230M-Q5_K_M.gguf', trackers: ['wss://tracker.webtorrent.dev'], webSeeds: ['https://huggingface.co/x.gguf'] });
// base32 form of the same hash (RFC 4648 alphabet).
const b32 = 'ZHQVOY7XELZD5GFCTXWN7LRUDOMNKMCW';
assert.equal(base32ToHex(b32), hex);
assert.equal(parseTorrentInput(`magnet:?xt=urn:btih:${b32.toLowerCase()}`).infoHash, hex);
assert.throws(() => parseTorrentInput('magnet:?dn=foo'), /info hash/);
assert.throws(() => parseTorrentInput('magnet:?xt=urn:btmh:1220abcd'), /v1 info hash/, 'v2-only magnets are refused with a reason');

// 2. .torrent URLs; anything else is not a torrent.
assert.deepEqual(parseTorrentInput('https://example.org/models/qwen.torrent'), { kind: 'url', url: 'https://example.org/models/qwen.torrent' });
assert.deepEqual(parseTorrentInput(' https://example.org/a.torrent?dl=1 '), { kind: 'url', url: 'https://example.org/a.torrent?dl=1' });
assert.equal(parseTorrentInput('https://huggingface.co/x/resolve/main/model.gguf'), null);
assert.equal(parseTorrentInput('LiquidAI/LFM2.5-230M-ONNX'), null);
assert.equal(parseTorrentInput(''), null);

// 3. Picking the model file.
const f = (name, length) => ({ name, path: 'dir/' + name, length });
assert.equal(pickTorrentGguf([f('README.md', 10), f('model.gguf', 100)]), 1, 'the only gguf');
assert.equal(pickTorrentGguf([f('mmproj-F16.gguf', 900), f('model-Q4.gguf', 500)]), 1, 'a vision projector is never the model');
assert.equal(pickTorrentGguf([f('m-Q4.gguf', 500), f('m-Q8.gguf', 900)]), 1, 'largest of several quants');
assert.equal(pickTorrentGguf([f('m-00002-of-00003.gguf', 9), f('m-00001-of-00003.gguf', 9), f('m-00003-of-00003.gguf', 9)]), 1, 'first shard of a split');
assert.equal(pickTorrentGguf([f('mmproj.gguf', 9)]), 0, 'only a projector: still a gguf');
assert.equal(pickTorrentGguf([f('weights.safetensors', 9), f('config.json', 1)]), -1, 'no gguf');
assert.equal(pickTorrentGguf([]), -1);

// 4. Progress line.
assert.equal(
  torrentStatusLine({ name: 'm.gguf', done: 52428800, total: 104857600, speed: 1048576 * 2, peers: 1, webSeeds: 1 }),
  'Torrent: m.gguf · 50% (50.0 of 100.0 MB) · 2.0 MB/s from 1 peer + 1 web seed · 25 s left');
assert.equal(
  torrentStatusLine({ name: 'm.gguf', done: 0, total: 3 * 1073741824, speed: 0, peers: 0, webSeeds: 0 }),
  'Torrent: m.gguf · 0% (0.0 of 3072 MB) · 0.0 MB/s from 0 peers');
assert.ok(TORRENT_WEBRTC_TRACKERS.every((t) => t.startsWith('wss://')), 'browser trackers are WebSocket trackers');

console.log('torrent-gguf: all checks passed');
