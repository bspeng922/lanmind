import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addGeneratedPassword,
  renderHighlightedPassword,
  type GeneratedPasswordRecord,
} from './GeneratorPanel';

import { removeLegacyGeneratorHistory } from '../../../src/utils/legacySecrets';

test('generator history stays in memory and legacy plaintext is removed on startup', () => {
  const key = 'lanmind_vault_generator_history';
  const store = new Map([[key, 'old'], ['vault', 'preserved']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    removeItem: (k: string) => store.delete(k), setItem: (k: string, v: string) => store.set(k, v),
  } });
  removeLegacyGeneratorHistory();
  let history: GeneratedPasswordRecord[] = [];
  for (let i = 0; i < 60; i++) history = addGeneratedPassword(history, { id: String(i), password: `p${i}`, createdAt: i });
  assert.equal(history.length, 50);
  assert.equal(history[0].password, 'p59');
  assert.deepEqual([...store], [['vault', 'preserved']]);
});

test('renderHighlightedPassword classifies characters accurately into styled elements', () => {
  const elements = renderHighlightedPassword('A1#');
  assert.ok(Array.isArray(elements));
  assert.equal(elements.length, 3);

  // Letter 'A' -> text-main
  assert.ok(elements[0].props.className.includes('text-main'));
  // Digit '1' -> text-blue-500
  assert.ok(elements[1].props.className.includes('text-blue-500'));
  // Symbol '#' -> text-rose-500
  assert.ok(elements[2].props.className.includes('text-rose-500'));

  // Null for empty string
  assert.equal(renderHighlightedPassword(''), null);
});

