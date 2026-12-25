// Generate one static manifest after all matrix jobs finish. Keeping this out
// of the parallel upload jobs prevents one platform overwriting another.
export async function updaterManifest(tag, assets, readSignature) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('Expected a stable version tag');
  const version = tag.slice(1);
  const platforms = {};
  const targets = [
    ['darwin-aarch64', /_aarch64\.app\.tar\.gz$/i],
    ['darwin-x86_64', /_(?:x64|x86_64)\.app\.tar\.gz$/i],
    ['windows-x86_64-nsis', /_x64-setup\.exe$/i],
    ['windows-x86_64-msi', /_x64(?:_en-US)?\.msi$/i],
    ['linux-x86_64', /_(?:amd64|x86_64|x64)\.AppImage$/],
  ];
  for (const [target, pattern] of targets) {
    const files = assets.filter(item => pattern.test(item.name));
    const file = files[0];
    if (files.length !== 1 || !file.size || file.size > 256 * 1024 * 1024) throw new Error(`Missing, ambiguous or oversized package for ${target}`);
    const matches = assets.filter(item => item.name === `${file.name}.sig`);
    if (matches.length !== 1 || matches[0].size > 8192) throw new Error(`Missing or invalid signature file for ${target}`);
    const signature = (await readSignature(matches[0])).trim();
    // Check the CLI included the release version. The native updater verifies
    // the signed comment and the downloaded bytes against its embedded key.
    const comment = Buffer.from(signature, 'base64').toString('utf8').split(/\r?\n/)[2];
    if (!comment?.startsWith('trusted comment: ') || !comment.split(/\s+/).includes(`version:${version}`)) {
      throw new Error(`Missing signed version for ${target}`);
    }
    const repository = 'https://github.com/bspeng922/lanmind/releases/download/';
    const draft = new URL(file.browser_download_url);
    if (!draft.href.startsWith(repository) || decodeURIComponent(draft.pathname.split('/').pop()) !== file.name || !/^[A-Za-z0-9_.-]+$/.test(file.name)) {
      throw new Error(`Unexpected URL for ${target}`);
    }
    // GitHub may give draft assets a temporary untagged URL. Publish the tag URL.
    platforms[target] = { url: `${repository}${tag}/${file.name}`, signature };
  }
  platforms['windows-x86_64'] = platforms['windows-x86_64-nsis'];
  return { version, platforms };
}
