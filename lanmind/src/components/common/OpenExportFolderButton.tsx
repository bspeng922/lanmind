import { tr } from '../../i18n';
import { ApiService } from '../../services/api';
import { showToast } from '../../utils/toast';

export function OpenExportFolderButton({ path }: { path?: string | null }) {
  if (!path) return null;
  return (
    <button
      type="button"
      title={path}
      className="pointer-events-auto shrink-0 rounded text-inherit underline underline-offset-2 hover:text-main focus-visible:outline-2 focus-visible:outline-offset-2"
      onClick={() => void ApiService.showItemInFolder(path).catch(() => {
        showToast(tr('common:fileTransfer.couldNotOpenContainingFolder'), 'error');
      })}
    >
      {tr('common:fileTransfer.openContainingFolder')}
    </button>
  );
}
