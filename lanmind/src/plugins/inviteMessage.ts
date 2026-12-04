const prefix = 'plugin-invite-';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function pluginInviteId(messageId: string): string | null {
  if (!messageId.startsWith(prefix)) return null;
  const id = messageId.slice(prefix.length);
  return uuid.test(id) ? id : null;
}

export function parsePluginInviteMessage(messageId: string, content: string) {
  const id = pluginInviteId(messageId);
  if (!id) return null;
  const link = `\nlanmind://plugin-invite/${id}`;
  if (!content.endsWith(link)) return null;
  const text = content.slice(0, -link.length);
  const labelStart = text.lastIndexOf('\n');
  if (labelStart <= 0) return null;
  const label = text.slice(labelStart + 1).trim();
  return label ? { id, label, text: text.slice(0, labelStart) } : null;
}
