/**
 * wikiTableActions — Pure DOM helpers for Vditor IR table cell operations.
 *
 * CALLING SPEC:
 *   insertTableRow(table, cell, 'above' | 'below') -> HTMLElement | null
 *   insertTableColumn(table, cell, 'left' | 'right') -> HTMLElement | null
 *   deleteTableRow(table, cell) -> HTMLElement | null
 *   deleteTableColumn(table, cell) -> HTMLElement | null
 *   setTableColumnAlign(table, cell, 'left' | 'center' | 'right') -> void
 *   deleteEntireTable(table) -> HTMLElement
 */

export type TableAlign = 'left' | 'center' | 'right';

function getColumnIndex(cell: HTMLTableCellElement): number {
  const row = cell.parentElement as HTMLTableRowElement | null;
  if (!row) return 0;
  return Array.from(row.cells).indexOf(cell);
}

function createEmptyParagraph(): HTMLParagraphElement {
  const p = document.createElement('p');
  p.setAttribute('data-block', '0');
  p.innerHTML = '\n';
  return p;
}

function createCell(tag: 'th' | 'td', align: string | null): HTMLTableCellElement {
  const cell = document.createElement(tag);
  if (align) cell.setAttribute('align', align);
  cell.textContent = ' ';
  return cell;
}

export function insertTableRow(
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
  position: 'above' | 'below',
): HTMLElement | null {
  const currentRow = cell.parentElement as HTMLTableRowElement | null;
  if (!currentRow) return null;
  const colIndex = getColumnIndex(cell);
  const aligns = Array.from(currentRow.cells).map((c) => c.getAttribute('align'));

  if (cell.tagName === 'TH') {
    if (position === 'below') {
      let tbody = table.tBodies[0];
      if (!tbody) {
        tbody = document.createElement('tbody');
        table.appendChild(tbody);
      }
      const tr = document.createElement('tr');
      aligns.forEach((align) => tr.appendChild(createCell('td', align)));
      tbody.insertBefore(tr, tbody.firstChild);
      return tr.cells[colIndex] || tr.cells[0] || null;
    }

    // Insert above header: promote new empty header row and move current header into tbody.
    let tbody = table.tBodies[0];
    if (!tbody) {
      tbody = document.createElement('tbody');
      table.appendChild(tbody);
    }
    const demotedRow = document.createElement('tr');
    Array.from(currentRow.cells).forEach((oldCell) => {
      const td = document.createElement('td');
      const align = oldCell.getAttribute('align');
      if (align) td.setAttribute('align', align);
      td.innerHTML = oldCell.innerHTML;
      demotedRow.appendChild(td);
      oldCell.innerHTML = ' ';
    });
    tbody.insertBefore(demotedRow, tbody.firstChild);
    return currentRow.cells[colIndex] || currentRow.cells[0] || null;
  }

  const newRow = document.createElement('tr');
  aligns.forEach((align) => newRow.appendChild(createCell('td', align)));
  currentRow.insertAdjacentElement(position === 'above' ? 'beforebegin' : 'afterend', newRow);
  return newRow.cells[colIndex] || newRow.cells[0] || null;
}

export function insertTableColumn(
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
  position: 'left' | 'right',
): HTMLElement | null {
  const colIndex = getColumnIndex(cell);
  const rows = Array.from(table.rows);
  const currentRow = cell.parentElement as HTMLTableRowElement | null;
  const insertPos = position === 'left' ? 'beforebegin' : 'afterend';
  let targetFocusCell: HTMLElement | null = null;

  rows.forEach((row, rowIdx) => {
    const refCell = row.cells[colIndex] || row.cells[row.cells.length - 1];
    if (!refCell) return;
    const isHeader = rowIdx === 0 || refCell.tagName === 'TH';
    const newCell = createCell(isHeader ? 'th' : 'td', refCell.getAttribute('align'));
    refCell.insertAdjacentElement(insertPos, newCell);
    if (row === currentRow) {
      targetFocusCell = newCell;
    }
  });

  return targetFocusCell;
}

export function deleteTableRow(
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
): HTMLElement | null {
  const currentRow = cell.parentElement as HTMLTableRowElement | null;
  if (!currentRow) return null;
  const colIndex = getColumnIndex(cell);

  if (cell.tagName === 'TH') {
    const tbody = table.tBodies[0];
    const firstBodyRow = tbody?.rows[0];
    if (!tbody || !firstBodyRow) {
      return deleteEntireTable(table);
    }
    Array.from(currentRow.cells).forEach((th, idx) => {
      const nextSource = firstBodyRow.cells[idx];
      th.innerHTML = nextSource ? nextSource.innerHTML : '';
    });
    firstBodyRow.remove();
    if (tbody.rows.length === 0) tbody.remove();
    return currentRow.cells[Math.min(colIndex, currentRow.cells.length - 1)] || null;
  }

  const tbody = currentRow.parentElement;
  const nextFocusRow =
    (currentRow.previousElementSibling as HTMLTableRowElement | null) ||
    (currentRow.nextElementSibling as HTMLTableRowElement | null) ||
    table.tHead?.rows[0] ||
    null;

  currentRow.remove();
  if (tbody && tbody.tagName === 'TBODY' && tbody.children.length === 0) {
    tbody.remove();
  }
  return nextFocusRow?.cells[Math.min(colIndex, nextFocusRow.cells.length - 1)] || null;
}

export function deleteTableColumn(
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
): HTMLElement | null {
  const currentRow = cell.parentElement as HTMLTableRowElement | null;
  if (!currentRow) return null;
  if (currentRow.cells.length <= 1) {
    return deleteEntireTable(table);
  }
  const colIndex = getColumnIndex(cell);
  const nextFocusCell =
    (cell.previousElementSibling as HTMLElement | null) ||
    (cell.nextElementSibling as HTMLElement | null);

  Array.from(table.rows).forEach((row) => {
    row.cells[colIndex]?.remove();
  });
  return nextFocusCell;
}

export function setTableColumnAlign(
  table: HTMLTableElement,
  cell: HTMLTableCellElement,
  align: TableAlign,
): void {
  const colIndex = getColumnIndex(cell);
  Array.from(table.rows).forEach((row) => {
    const targetCell = row.cells[colIndex];
    if (targetCell) targetCell.setAttribute('align', align);
  });
}

export function deleteEntireTable(table: HTMLTableElement): HTMLElement {
  const paragraph = createEmptyParagraph();
  table.replaceWith(paragraph);
  return paragraph;
}
