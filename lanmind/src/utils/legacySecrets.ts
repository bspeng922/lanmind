// Run before the application mounts, including when the vault plugin is disabled.
export function removeLegacyGeneratorHistory() {
  try { localStorage.removeItem('lanmind_vault_generator_history'); }
  catch { console.warn('Unable to clear legacy generator history from browser storage'); }
}
