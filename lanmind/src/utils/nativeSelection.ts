type Options = { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[]; directory?: boolean; multiple?: boolean };
export function selectNativePath(purpose: 'upload_project_files_from_paths', options: Options): Promise<string[]>;
export function selectNativePath(purpose: string, options: Options): Promise<string | null>;
export async function selectNativePath(purpose: string, options: Options): Promise<string | string[] | null> {
  const { invoke } = await import('../services/api');
  const paths = await invoke<string[]>('select_native_path', { purpose, options });
  return purpose === 'upload_project_files_from_paths' ? paths : paths[0] ?? null;
}
