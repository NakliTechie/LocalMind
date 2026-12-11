// Node proof for the TORRENT-GGUF helpers (index.html): magnet and .torrent URL parsing, base32 info hashes,
// choosing the model file inside a torrent, and the progress line. The download itself (WebTorrent over WebRTC
// and web seeds into OPFS) needs a browser; it was checked by hand in Chrome.
// Run: node scripts/test-torrent-gguf.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const src = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const block = /\/\/ TORRENT-GGUF[\s\S]*?\/\/ END TORRENT-GGUF/.exec(src);
assert.ok(block, 'TORRENT-GGUF block missing from index.html');
const { parseTorrentInput, pickTorrentGguf, torrentStatusLine, base32ToHex, TORRENT_WEBRTC_TRACKERS, parseSelectOnly, padFileRangeLength, torrentStallHint, torrentWebSeedRewrite,
  torrentHfRepo, torrentSyntheticRepo, torrentRelPath, isOnnxRepoTorrent, pickOnnxDtype, torrentOnnxPlan, torrentNoSeedLine, torrentFileListUrl } =
  new Function(block[0] + '\nreturn { parseTorrentInput, pickTorrentGguf, torrentStatusLine, base32ToHex, TORRENT_WEBRTC_TRACKERS, parseSelectOnly, padFileRangeLength, torrentStallHint, torrentWebSeedRewrite, torrentHfRepo, torrentSyntheticRepo, torrentRelPath, isOnnxRepoTorrent, pickOnnxDtype, torrentOnnxPlan, torrentNoSeedLine, torrentFileListUrl };')();

// 1. Magnet links: hex and base32 info hashes, name, trackers, web seeds.
const hex = 'c9e15763f722f23e98a29decdfae341b98d53056';
const m = parseTorrentInput(`magnet:?xt=urn:btih:${hex.toUpperCase()}&dn=LFM2.5-230M-Q5_K_M.gguf&tr=wss%3A%2F%2Ftracker.webtorrent.dev&ws=https%3A%2F%2Fhuggingface.co%2Fx.gguf`);
assert.deepEqual(m, { kind: 'magnet', infoHash: hex, name: 'LFM2.5-230M-Q5_K_M.gguf', trackers: ['wss://tracker.webtorrent.dev'], webSeeds: ['https://huggingface.co/x.gguf'], exactSources: [], selectOnly: [] });
// A hybrid v1/v2 magnet in the form pirateface.co publishes: the v1 hash is used; xs= and so= are read.
const pf = parseTorrentInput('magnet:?xt=urn:btih:74271c7f4cea3a5149eafd4bc13b248cbaf988ef&xt=urn:btmh:122044b2feeee692d68df0d2d2ce451a432191bd50dffdc5103a9652de527fb245f6&tr=udp%3A%2F%2Ftracker.pirateface.co%3A6969%2Fannounce&ws=https%3A%2F%2Fpirateface.co%2Fapi%2Fws%2FLiquidAI%2FLFM2.5-350M%2Fabc%2F&xs=https%3A%2F%2Fpirateface.co%2Ft%2Fx.torrent&so=0,2,4-6');
assert.equal(pf.infoHash, '74271c7f4cea3a5149eafd4bc13b248cbaf988ef');
assert.deepEqual(pf.exactSources, ['https://pirateface.co/t/x.torrent']);
assert.deepEqual(pf.selectOnly, [0, 2, 4, 5, 6]);
assert.deepEqual(parseSelectOnly('3, x, 7-8'), [3, 7, 8]);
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
assert.equal(pickTorrentGguf([f('m-Q4.gguf', 500), f('m-Q8.gguf', 900)]), 1, 'unknown quant names: the largest');
// A GGUF repository torrent: Q4_K_M by default, so=-named file wins, split parts count by their first shard.
const repo = [f('README.md', 9), f('LFM2.5-350M-F16.gguf', 700), f('LFM2.5-350M-Q8_0.gguf', 380), f('LFM2.5-350M-Q4_K_M.gguf', 230), f('LFM2.5-350M-Q5_K_M.gguf', 260)];
assert.equal(pickTorrentGguf(repo), 3, 'Q4_K_M first');
assert.equal(pickTorrentGguf(repo, [2]), 2, 'so= names Q8_0');
assert.equal(pickTorrentGguf(repo, [0]), 3, 'so= naming a non-GGUF file is ignored');
assert.equal(pickTorrentGguf([f('m-F16.gguf', 700), f('m-Q8_0.gguf', 380)]), 1, 'Q8_0 before F16');
assert.equal(pickTorrentGguf([f('q4_k_m.gguf', 5), f('m-Q4_K_M-imat.gguf', 6)]), 0, 'case-insensitive, smallest of equal quants');
assert.equal(pickTorrentGguf([f('big-00002-of-00002.gguf', 9), f('big-00001-of-00002.gguf', 9), f('small-Q4_K_M.gguf', 9)]), 2, 'a whole Q4_K_M file beats a split');
assert.equal(pickTorrentGguf([f('big-00002-of-00002.gguf', 9)]), -1, 'a later shard alone is not a model');
assert.equal(pickTorrentGguf([f('m-00002-of-00003.gguf', 9), f('m-00001-of-00003.gguf', 9), f('m-00003-of-00003.gguf', 9)]), 1, 'first shard of a split');
assert.equal(pickTorrentGguf([f('mmproj.gguf', 9)]), 0, 'only a projector: still a gguf');
assert.equal(pickTorrentGguf([f('weights.safetensors', 9), f('config.json', 1)]), -1, 'no gguf');
assert.equal(pickTorrentGguf([]), -1);

// 3b. BEP 47 pad files: zeros of the requested length; every other URL passes through.
assert.equal(padFileRangeLength('https://seed.example/ws/LFM2.5-350M/.pad/262144', 'bytes=0-262143'), 262144);
assert.equal(padFileRangeLength('http://127.0.0.1:8793/ws/x/.pad/100', 'bytes=10-19'), 10);
assert.equal(padFileRangeLength('https://pirateface.co/api/ws/Qwen/Qwen3-0.6B-GGUF/23749fefcc72300e3a2ad315e1317431b06b590a/Qwen3-0.6B-GGUF/.pad/2-184672', 'bytes=0-184671'), 184672, 'pirateface names pads <n>-<length>');
assert.equal(padFileRangeLength('https://seed.example/ws/x/_____padding_file_3_if%20you%20see%20this', 'bytes=0-9'), 10);
assert.equal(padFileRangeLength('https://seed.example/ws/x/model.gguf', 'bytes=0-9'), null);
assert.equal(padFileRangeLength('https://seed.example/ws/x/.pad/100', null), null, 'no range: not a web-seed piece request');
assert.equal(padFileRangeLength('not a url', 'bytes=0-9'), null);

// 3b2. pirateface.co web seeds go to the Hugging Face file at the same revision; nothing else is rewritten.
const rev = '23749fefcc72300e3a2ad315e1317431b06b590a';
assert.equal(torrentWebSeedRewrite(`https://pirateface.co/api/ws/Qwen/Qwen3-0.6B-GGUF/${rev}/Qwen3-0.6B-GGUF/Qwen3-0.6B-Q8_0.gguf`),
  `https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/${rev}/Qwen3-0.6B-Q8_0.gguf`);
assert.equal(torrentWebSeedRewrite(`https://pirateface.co/api/ws/LiquidAI/LFM2.5-350M-GGUF/${rev}/name/qad/config.json`),
  `https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/${rev}/qad/config.json`, 'sub-folders keep their path');
assert.equal(torrentWebSeedRewrite(`https://pirateface.co/api/ws/Qwen/Qwen3-0.6B-GGUF/${rev}/`), null, 'the bare seed URL is not a file');
assert.equal(torrentWebSeedRewrite('https://huggingface.co/x/resolve/main/m.gguf'), null);
assert.equal(torrentWebSeedRewrite('https://evil.example/api/ws/a/b/' + rev + '/n/f'), null);

// 3c. Stall hints name what a magnet lacks.
const bare = parseTorrentInput('magnet:?xt=urn:btih:74271c7f4cea3a5149eafd4bc13b248cbaf988ef&tr=udp%3A%2F%2Ft%3A1&ws=http%3A%2F%2F1.2.3.4%2F');
assert.match(torrentStallHint(bare, 'https:'), /neither a wss:\/\/ tracker nor an xs= link/);
assert.match(torrentStallHint(bare, 'https:'), /plain http:\/\//);
assert.doesNotMatch(torrentStallHint(bare, 'http:'), /plain http/);
assert.doesNotMatch(torrentStallHint(pf, 'https:'), /neither/, 'xs= lets it start');
assert.match(torrentStallHint(bare, 'https:'), /^No seeds found yet/, 'the message leads with no seeds');
assert.match(torrentStallHint(pf, 'https:'), /huggingface\.co\/LiquidAI\/LFM2\.5-350M\. LocalMind loads GGUF and ONNX builds/, 'a pirateface magnet names its Hugging Face repository');
assert.match(torrentStallHint(parseTorrentInput('magnet:?xt=urn:btih:74271c7f4cea3a5149eafd4bc13b248cbaf988ef&ws=https%3A%2F%2Fpirateface.co%2Fapi%2Fws%2FQwen%2FQwen3-0.6B-GGUF%2Fabc%2F'), 'https:'), /Qwen3-0\.6B-GGUF; paste a \.gguf file's link/);
const pfOnnx = parseTorrentInput('magnet:?xt=urn:btih:74271c7f4cea3a5149eafd4bc13b248cbaf988ef&ws=https%3A%2F%2Fpirateface.co%2Fapi%2Fws%2FLiquidAI%2FLFM3-1.7B-ONNX%2Fabc%2F');
assert.match(torrentStallHint(pfOnnx, 'https:'), /paste LiquidAI\/LFM3-1\.7B-ONNX into this box/);
assert.equal(torrentNoSeedLine({ name: 'm.gguf', done: 52428800, total: 104857600, peers: 0 }),
  'Torrent: m.gguf · 50% · no seeds online right now (0 peers, no data for 30 s). The download continues when someone shares this torrent; what has arrived is kept.');

// 4. Progress line.
assert.equal(
  torrentStatusLine({ name: 'm.gguf', done: 52428800, total: 104857600, speed: 1048576 * 2, peers: 1, webSeeds: 1 }),
  'Torrent: m.gguf · 50% (50.0 of 100.0 MB) · 2.0 MB/s from 1 peer + 1 web seed · 25 s left');
assert.equal(
  torrentStatusLine({ name: 'm.gguf', done: 0, total: 3 * 1073741824, speed: 0, peers: 0, webSeeds: 0 }),
  'Torrent: m.gguf · 0% (0.0 of 3072 MB) · 0.0 MB/s from 0 peers');
assert.ok(TORRENT_WEBRTC_TRACKERS.every((t) => t.startsWith('wss://')), 'browser trackers are WebSocket trackers');


// 7. ONNX repository torrents.
assert.equal(torrentHfRepo(['https://pirateface.co/api/ws/LiquidAI/LFM3-1.7B-ONNX/0123456789abcdef0123456789abcdef01234567/']), 'LiquidAI/LFM3-1.7B-ONNX');
assert.equal(torrentHfRepo(['http://other/x', 'https://huggingface.co/onnx-community/gemma-4-E2B-it-ONNX/resolve/main/']), 'onnx-community/gemma-4-E2B-it-ONNX');
assert.equal(torrentHfRepo(['https://example.org/seed/']), null);
assert.equal(torrentHfRepo(undefined), null);
assert.equal(torrentSyntheticRepo('d7192b394e63b95757e75d6d59a8f931aa079515', 'My Model (v2)'), 'torrent-d7192b39/My-Model-v2-');
assert.equal(torrentRelPath('LFM3-1.7B-ONNX/onnx/model_q4f16.onnx', 'LFM3-1.7B-ONNX'), 'onnx/model_q4f16.onnx');
assert.equal(torrentRelPath('model.onnx', 'model.onnx'), 'model.onnx', 'a single-file torrent keeps its name');
assert.ok(isOnnxRepoTorrent(['config.json', 'onnx/model_q4f16.onnx']));
assert.ok(!isOnnxRepoTorrent(['onnx/model_q4f16.onnx']), 'no config.json: not loadable by transformers.js');
assert.ok(!isOnnxRepoTorrent(['config.json', 'model.safetensors']));
assert.equal(pickOnnxDtype({ fp16: { files: [1] }, q4f16: { files: [1] } }), 'q4f16');
assert.equal(pickOnnxDtype({ fp32: { files: [1] } }), 'fp32');
assert.equal(pickOnnxDtype({ q4: { files: [] } }), null);
const MB = 1048576;
const repoFiles = [
  { rel: 'config.json', length: 2000 }, { rel: '.pad/1-1000', length: 1000 }, { rel: 'tokenizer.json', length: 9 * MB },
  { rel: 'chat_template.jinja', length: 4000 }, { rel: 'onnx/model_q4f16.onnx', length: 300000 }, { rel: 'onnx/model_q4f16.onnx_data', length: 1200 * MB },
  { rel: 'onnx/model_fp16.onnx', length: 300000 }, { rel: 'onnx/model_fp16.onnx_data', length: 2000 * MB }, { rel: 'model.safetensors', length: 3000 * MB },
];
const plan = torrentOnnxPlan(repoFiles, ['config.json', 'onnx/model_q4f16.onnx', 'onnx/model_q4f16.onnx_data', 'generation_config.json']);
assert.deepEqual(plan, { indices: [0, 2, 3, 4, 5], missing: [] }, 'the q4f16 files plus small files; no pad, fp16 or safetensors; an absent optional config is not missing');
assert.deepEqual(torrentOnnxPlan(repoFiles, ['config.json', 'onnx/model_q4.onnx']).missing, ['onnx/model_q4.onnx']);

// Lodessa file-list service: only for a magnet with no xs= link that mirrors a Hugging Face repository.
const pfMag = 'magnet:?xt=urn:btih:d7192b394e63b95757e75d6d59a8f931aa079515&tr=udp%3A%2F%2Ftracker.pirateface.co%3A6969%2Fannounce&ws=https%3A%2F%2Fpirateface.co%2Fapi%2Fws%2FQwen%2FQwen3-0.6B-GGUF%2F23749fefcc72300e3a2ad315e1317431b06b590a%2F';
assert.equal(torrentFileListUrl('https://l.example/', pfMag, parseTorrentInput(pfMag)), 'https://l.example/v1/torrent?magnet=' + encodeURIComponent(pfMag));
assert.equal(torrentFileListUrl('https://l.example', pfMag + '&xs=https%3A%2F%2Fx%2Fa.torrent', parseTorrentInput(pfMag + '&xs=https%3A%2F%2Fx%2Fa.torrent')), null, 'an xs= link is used directly');
const plainMag = 'magnet:?xt=urn:btih:d7192b394e63b95757e75d6d59a8f931aa079515&tr=wss%3A%2F%2Ftracker.webtorrent.dev';
assert.equal(torrentFileListUrl('https://l.example', plainMag, parseTorrentInput(plainMag)), null, 'no mirrored repository, no service call');
assert.equal(torrentFileListUrl('https://l.example', 'https://x/a.torrent', parseTorrentInput('https://x/a.torrent')), null);

console.log('torrent-gguf: all checks passed');
