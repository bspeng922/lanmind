import test from 'node:test';
import assert from 'node:assert/strict';
import { updaterManifest } from './updater-release.mjs';

const tag = 'v1.2.3';
const names = ['LanMind_aarch64.app.tar.gz', 'LanMind_x64.app.tar.gz', 'LanMind_1.2.3_x64-setup.exe',
  'LanMind_1.2.3_x64_en-US.msi', 'LanMind_1.2.3_x64_zh-CN.msi', 'LanMind_1.2.3_amd64.AppImage'];
const files = names.flatMap(name => [name, `${name}.sig`]).map(name => ({ name, size: 1024,
  browser_download_url: `https://github.com/bspeng922/lanmind/releases/download/${tag}/${name}` }));
const metadata = version => Buffer.from(`fixture\nfixture\ntrusted comment: timestamp:1\tfile:fixture\tversion:${version}\nfixture`).toString('base64');
const read = async () => metadata('1.2.3');

test('release manifest selects both Mac architectures, AppImage and Windows installer formats', async () => {
  const { version, platforms } = await updaterManifest(tag, files, read);
  assert.equal(version, '1.2.3');
  const draft = files.map(f => ({ ...f, browser_download_url: f.browser_download_url.replace(tag, 'untagged-123') }));
  assert.deepEqual(await updaterManifest(tag, draft, read), { version, platforms });
  assert.equal(Object.keys(platforms).length, 6);
  assert.ok(platforms['darwin-aarch64'].url.endsWith('aarch64.app.tar.gz'));
  assert.ok(platforms['darwin-x86_64'].url.endsWith('x64.app.tar.gz'));
  assert.ok(platforms['windows-x86_64-msi'].url.endsWith('en-US.msi'));
  assert.ok(platforms['windows-x86_64'].url.endsWith('setup.exe'));
  assert.ok(platforms['linux-x86_64'].url.endsWith('AppImage'));
});

test('do not publish an incomplete, mismatched or ambiguous updater manifest', async () => {
  for (const assets of [files.slice(1), files.slice(0,-1), [...files,files[0]],
    [{ ...files[0], size: 256 * 1024 * 1024 + 1 }, ...files.slice(1)],
    [{ ...files[0], browser_download_url: 'https://example.invalid/fixture' }, ...files.slice(1)]]) {
    await assert.rejects(updaterManifest(tag, assets, read));
  }
  await assert.rejects(updaterManifest(`${tag}-rc.1`, files, read));
  await assert.rejects(updaterManifest(tag, files, async () => metadata('1.2.30')));
  await assert.rejects(updaterManifest(tag, files, async () => ''));
});
