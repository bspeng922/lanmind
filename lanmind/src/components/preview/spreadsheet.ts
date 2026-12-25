import * as XLSX from 'xlsx';
export type CellValue = string | number | boolean | Date | null;
export interface SheetGrid {
    rows: CellValue[][];
    maxCols: number;
    truncated?: boolean;
}
/** Keep the existing 1,000-row preview, including worksheets with an offset origin. */
export function sheetGrid(sheet: XLSX.WorkSheet): SheetGrid {
    const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : undefined;
    if (!range) return { rows: [], maxCols: 8 };
    const maxCells = 100_000;
    const requestedRows = Math.min(1000, range.e.r - range.s.r + 1);
    // A short sheet can use the full virtualized width. Preserve up to 256
    // columns on taller sheets and reduce the rows to fit the same budget.
    const columnBudget = Math.min(1024, Math.max(256, Math.floor(maxCells / requestedRows)));
    const width = Math.min(columnBudget, range.e.c - range.s.c + 1);
    const height = Math.min(requestedRows, Math.floor(maxCells / width));
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
        throw new Error('Invalid worksheet dimensions');
    }
    const truncated = range.e.c >= range.s.c + width || range.e.r >= range.s.r + height;
    range.e.c = range.s.c + width - 1;
    range.e.r = range.s.r + height - 1;
    const rows = XLSX.utils.sheet_to_json<CellValue[]>(sheet, { header: 1, defval: '', range });
    return { rows, truncated, maxCols: Math.max(8, ...rows.map(row => row.length)) };
}
