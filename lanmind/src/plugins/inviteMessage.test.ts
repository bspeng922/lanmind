import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePluginInviteMessage } from './inviteMessage';

test('only a matching invitation message ID and link are actionable', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const messageId = `plugin-invite-${id}`;
  const content = `插件邀请\n邀请你开始会话。\n接受\nlanmind://plugin-invite/${id}`;
  assert.deepEqual(parsePluginInviteMessage(messageId, content), { id, label: '接受', text: '插件邀请\n邀请你开始会话。' });
  assert.equal(parsePluginInviteMessage('msg-copied', content), null);
  assert.equal(parsePluginInviteMessage(messageId, content.replace(/1$/, '2')), null);
  assert.equal(parsePluginInviteMessage(messageId, content.replace('lanmind:', 'https:')), null);
});
