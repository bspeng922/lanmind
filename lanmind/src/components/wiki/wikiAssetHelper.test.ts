import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractWikiAssetFileName,
  isWikiAssetUrl,
  normalizeWikiAssetPath,
} from './wikiAssetHelper';

test('isWikiAssetUrl detects relative, rooted, and parent-prefixed asset paths', () => {
  assert.equal(isWikiAssetUrl('assets/asset_123_report.pdf'), true);
  assert.equal(isWikiAssetUrl('/assets/asset_123_report.pdf'), true);
  assert.equal(isWikiAssetUrl('../assets/asset_123_report.pdf'), true);
  assert.equal(isWikiAssetUrl('https://example.com/assets/file.pdf'), false);
  assert.equal(isWikiAssetUrl('lanmind://wiki/doc-1'), false);
});

test('normalizeWikiAssetPath strips leading traversal slashes and decodes UTF-8 names', () => {
  assert.equal(
    normalizeWikiAssetPath('../../assets/asset_1_%E6%B5%8B%E8%AF%95%20%281%29.png'),
    'assets/asset_1_测试 (1).png',
  );
  assert.equal(
    normalizeWikiAssetPath('/assets/asset_1_spec.pdf?share=abc'),
    'assets/asset_1_spec.pdf',
  );
});

test('extractWikiAssetFileName strips legacy emoji markers and asset prefix', () => {
  assert.equal(
    extractWikiAssetFileName('assets/asset_abc-123_design.pdf', '📎 design.pdf'),
    'design.pdf',
  );
  assert.equal(
    extractWikiAssetFileName('assets/asset_abc-123_季度报告.xlsx', ''),
    '季度报告.xlsx',
  );
});
