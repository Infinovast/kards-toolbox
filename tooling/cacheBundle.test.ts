import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { staticAssetReader } from './staticAssets';
import { buildLooseCardPack, buildStaticPack, filterPackToDefaultCardImageVersion } from './packTools';
import { Kpak, hashPackKey, maskEntry, normalizeAssetPath, crc32 } from './kpak';
import { PACK_FOOTER_SIZE } from '../src/lib/cacheBundleFormat';
import { CARD_IMAGE_VERSIONS, DEFAULT_CARD_IMAGE_VERSION } from '../src/lib/cardImageVersions';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kards-kpak-'));
const salt = 'test-salt', key = (value: string) => hashPackKey(value, salt);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=', 'base64');
try {
  assert.equal(PACK_FOOTER_SIZE, 32);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  for (const name of ['../secret', 'assets/../secret', 'assets/a:bad', 'assets/a//b']) assert.throws(() => normalizeAssetPath(name));
  const file = path.join(root, 'roundtrip.kpak');
  const pack = await Kpak.open(file, { salt, writable: true, create: true });
  const original = Buffer.alloc(1024, 127); png.copy(original);
  await pack.append([{ key: key('a'), buffer: original, mime: 'image/png' }]);
  assert.deepEqual((await pack.read(key('a')))!.buffer, original);
  const raw = await fs.readFile(file);
  assert.equal(raw.indexOf(png.subarray(0, 8)), -1, 'PNG header is not present in raw pack');
  assert.deepEqual(maskEntry(maskEntry(original, 16, salt), 16, salt), original);
  assert.deepEqual(raw.subarray(16 + 128, 16 + original.length), original.subarray(128), 'mask changes only the first 128 bytes');
  const position = pack.entries.get(key('a'))!.offset, prefix = raw.subarray(0, pack.indexOffset);
  await Promise.all(['b', 'c', 'd'].map(name => pack.append([{ key: key(name), buffer: png, mime: 'image/png' }])));
  assert.equal(pack.entries.get(key('a'))!.offset, position, 'append never moves existing image data');
  assert.deepEqual((await fs.readFile(file)).subarray(0, prefix.length), prefix, 'old data bytes remain untouched');
  for (const name of ['a', 'b', 'c', 'd']) assert.ok(await pack.read(key(name)));
  await assert.rejects(() => Kpak.open(file, { salt: 'wrong' }), /SALT/);
  // A failed write restores the old tail, including failures halfway through a batch.
  const beforeFailure = await fs.readFile(file);
  await assert.rejects(() => pack.append([{ key: key('e'), buffer: png, mime: 'image/png' }, { key: key('f'), buffer: Buffer.alloc(0), mime: 'image/png' }]));
  assert.deepEqual(await fs.readFile(file), beforeFailure);
  // Simulate power loss after the old index was overwritten and the file grew.
  const old = await fs.readFile(file), offset = pack.indexOffset;
  const backup = Buffer.alloc(16); backup.write('KARDSBAK'); backup.writeBigUInt64LE(BigInt(offset), 8);
  await fs.writeFile(`${file}.idx.bak`, Buffer.concat([backup, old.subarray(offset)]));
  const handle = await fs.open(file, 'r+'); await handle.write(Buffer.alloc(2000, 7), 0, 2000, offset); await handle.close();
  const recovered = await Kpak.open(file, { salt, writable: true });
  assert.deepEqual(await fs.readFile(file), old);
  assert.deepEqual((await recovered.read(key('a')))!.buffer, original);
  await recovered.append([{ key: key('a'), buffer: png, mime: 'image/png' }], [key('b')]);
  assert.equal(await recovered.read(key('b')), null);
  assert.equal(recovered.deadBytes, original.length + png.length);
  const fragmentedSize = recovered.fileBytes;
  await fs.writeFile(`${file}.tmp`, 'abandoned compaction');
  await fs.writeFile(`${file}.tmp.idx.bak`, 'abandoned journal');
  await recovered.compact();
  assert.equal(recovered.deadBytes, 0); assert.ok(recovered.fileBytes < fragmentedSize);
  assert.deepEqual((await recovered.read(key('a')))!.buffer, png);
  // Automatic compaction at both thresholds.
  const big = Buffer.alloc(33 * 1024 * 1024, 13);
  await recovered.append([{ key: key('large'), buffer: big, mime: 'image/png' }]);
  await recovered.append([], [key('large')]);
  assert.equal(recovered.deadBytes, 0); assert.ok(recovered.fileBytes < big.length);
  // CRC catches corruption in the otherwise valid data region.
  const corrupt = await fs.open(file, 'r+'); await corrupt.write(Buffer.from([0]), 0, 1, recovered.entries.get(key('a'))!.offset); await corrupt.close();
  await assert.rejects(() => recovered.read(key('a')), /CRC32/);

  const cardPackFile = path.join(root, 'card-versions.kpak');
  const cardPack = await Kpak.open(cardPackFile, { salt, writable: true, create: true });
  const otherImageVersion = CARD_IMAGE_VERSIONS.find(version => version !== DEFAULT_CARD_IMAGE_VERSION)!;
  const cardImages = CARD_IMAGE_VERSIONS.flatMap(version => [
    { cardId: 'sample', variant: 'full' as const, version },
    { cardId: 'sample', variant: 'thumb' as const, version },
  ]);
  const weather = { cardId: 'temp_weather', variant: 'full' as const, url: 'https://kards-assets.kardsdecker.com/CardImgs/temporary_weathers/weather.png' };
  await cardPack.append([
    ...cardImages.map(({ cardId, variant, version }) => {
      const url = `https://www.kards.com/images/card/v${version}/zh-Hans/${variant === 'thumb' ? 'thumb/' : ''}${cardId}.avif`;
      const meta = { cardId, variant, url };
      return { key: hashPackKey(JSON.stringify([cardId, variant, new URL(url).href]), salt), buffer: png, mime: 'image/png', meta };
    }),
    { key: hashPackKey(JSON.stringify([weather.cardId, weather.variant, new URL(weather.url).href]), salt), buffer: png, mime: 'image/png', meta: weather },
  ]);
  const versionStats = await filterPackToDefaultCardImageVersion(cardPackFile, salt);
  const defaultCardPack = await Kpak.open(cardPackFile, { salt });
  assert.deepEqual(versionStats, { version: DEFAULT_CARD_IMAGE_VERSION, versionedImages: 2, removedImages: 2 });
  assert.equal(defaultCardPack.entries.size, 3, 'packaging keeps default-version artwork and unversioned weather images');
  assert.ok([...defaultCardPack.entries.values()].every(entry => !entry.meta || !entry.meta.url.includes(`/card/v${otherImageVersion}/`)));
  assert.ok([...defaultCardPack.entries.values()].some(entry => entry.meta?.url === weather.url));

  const mixedSource = path.join(root, 'mixed-source.kpak');
  const mixedPack = await Kpak.open(mixedSource, { salt, writable: true, create: true });
  await mixedPack.append([
    ...cardImages.map(({ cardId, variant, version }) => {
      const url = `https://www.kards.com/images/card/v${version}/zh-Hans/${variant === 'thumb' ? 'thumb/' : ''}${cardId}.avif`;
      const meta = { cardId, variant, url };
      return { key: hashPackKey(JSON.stringify([cardId, variant, new URL(url).href]), salt), buffer: png, mime: 'image/png', meta };
    }),
  ]);
  const stageCards = createRequire(import.meta.url)('../scripts/card-pack-source.cjs').stageCards;
  const stagedOutput = path.join(root, 'staged-cards.kpak');
  const previousPackSalt = process.env.KARDS_PACK_SALT;
  process.env.KARDS_PACK_SALT = salt;
  try { await stageCards({ pack: mixedSource }, stagedOutput); }
  finally {
    if (previousPackSalt === undefined) delete process.env.KARDS_PACK_SALT;
    else process.env.KARDS_PACK_SALT = previousPackSalt;
  }
  const staged = await Kpak.open(stagedOutput, { salt });
  const unchangedSource = await Kpak.open(mixedSource, { salt });
  assert.equal(staged.entries.size, 2, 'the packaging entry point stages only the configured default-version card images');
  assert.equal(unchangedSource.entries.size, 4, 'staging leaves the source cache pack untouched');

  const looseCards = path.join(root, 'loose-cards');
  await fs.mkdir(looseCards);
  const looseImages = CARD_IMAGE_VERSIONS.map(version => ({
    cardId: 'sample', variant: 'full' as const,
    url: `https://www.kards.com/images/card/v${version}/zh-Hans/sample.avif`, file: `v${version}.avif`,
  })).concat([{ cardId: 'temp_weather', variant: 'full' as const, url: weather.url, file: 'weather.png' }]);
  for (const image of looseImages) await fs.writeFile(path.join(looseCards, image.file), png);
  await fs.writeFile(path.join(looseCards, 'manifest.json'), JSON.stringify({
    version: 2,
    images: looseImages.map(({ file, ...image }) => ({ ...image, file, mime: 'image/png' })),
  }));
  const looseOutput = path.join(root, 'loose-output.kpak');
  await buildLooseCardPack(looseCards, looseOutput, salt);
  const packagedLooseCards = await Kpak.open(looseOutput, { salt });
  assert.equal(packagedLooseCards.entries.size, 2, 'loose-manifest packaging also uses only the configured default-version card art');

  // Browser assets prefer the private files and fall back to the resource pack.
  const own = Buffer.concat([png, Buffer.from('original')]);
  const looseFile = path.join(root, 'assets-private', 'static', 'wildcards', 'elite', 'test.png');
  const url = '/assets/wildcards/elite/test.png';
  await fs.mkdir(path.dirname(looseFile), { recursive: true });
  await fs.writeFile(looseFile, png);
  const staticFile = await buildStaticPack(root, path.join(root, 'static.kpak'), salt);
  await fs.writeFile(looseFile, own);
  const readAsset = staticAssetReader(root, salt, staticFile);
  assert.deepEqual((await readAsset(url))!.buffer, own);
  await fs.unlink(looseFile);
  assert.deepEqual((await readAsset(url))!.buffer, png);
  await assert.rejects(() => readAsset('/assets/../outside.png'));
  console.log('KPAK tests passed: mask/hash, random reads, serialized tail append, rollback/recovery, CRC, delete/compaction, default card-image version filtering and static asset fallback');
} finally { await fs.rm(root, { recursive: true, force: true }); }
