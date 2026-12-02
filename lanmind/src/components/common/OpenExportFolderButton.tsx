import { tr } from '../../i18n';
import { ApiService } from '../../services/api';
import { showToast } from '../../utils/toast';

export function OpenExportFolderButton({
  path,
  onOpened,
}: {
  path?: string | null;
  onOpened: (button: HTMLButtonElement) => void;
}) {
  if (!path) return null;
  return (
    <button
      type="button"
      title={path}
      className="pointer-events-auto shrink-0 rounded text-inherit underline underline-offset-2 hover:text-main focus-visible:outline-2 focus-visible:outline-offset-2"
      onClick={(event) => {
        const button = event.currentTarget;
        void ApiService.showItemInFolder(path).then(
          () => onOpened(button),
          () => showToast(tr('common:fileTransfer.couldNotOpenContainingFolder'), 'error'),
        );
      }}
    >
      {tr('common:fileTransfer.openContainingFolder')}
    </button>
  );
}
