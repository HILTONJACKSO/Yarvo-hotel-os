import jsPDF from 'jspdf';
import domtoimage from 'dom-to-image-more';

export function downloadCSV(data: any[], filename: string) {
  if (!data || data.length === 0) {
    alert('No data available to export');
    return;
  }

  const headers = Object.keys(data[0]);
  const csvRows = [];
  csvRows.push(headers.join(','));

  for (const row of data) {
    const values = headers.map((header) => {
      const val = row[header];
      if (typeof val === 'string') {
        const escaped = val.replace(/"/g, '""');
        return `"${escaped}"`;
      }
      return val !== null && val !== undefined ? val : '';
    });
    csvRows.push(values.join(','));
  }

  const csvString = csvRows.join('\n');
  const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });

  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Resets scroll positions and triggers browser print so the entire work page/sheet
 * is printed across all columns and rows without viewport clipping.
 */
export function triggerFullPagePrint() {
  if (typeof window === 'undefined') return;
  const allNodes = Array.from(document.querySelectorAll<HTMLElement>('*'));
  for (const node of allNodes) {
    if (node.scrollLeft > 0) node.scrollLeft = 0;
  }
  window.print();
}

/**
 * Temporarily expands all scrollable/clipped containers inside element,
 * captures the entire full-width and full-height work sheet, and downloads it as a PDF.
 */
export async function exportElementToPdf(element: HTMLElement, filename: string, bgcolor = '#0a0d14') {
  if (!element) return;

  const savedStates: Array<{
    el: HTMLElement;
    overflow: string;
    overflowX: string;
    overflowY: string;
    maxHeight: string;
    height: string;
    width: string;
    scrollLeft: number;
    scrollTop: number;
  }> = [];

  const nodes = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))];

  try {
    for (const el of nodes) {
      const cs = window.getComputedStyle(el);
      const hasScrollOrClip =
        cs.overflow !== 'visible' ||
        cs.overflowX !== 'visible' ||
        cs.overflowY !== 'visible' ||
        (cs.maxHeight && cs.maxHeight !== 'none') ||
        el.scrollHeight > el.clientHeight + 2 ||
        el.scrollWidth > el.clientWidth + 2;

      if (hasScrollOrClip) {
        savedStates.push({
          el,
          overflow: el.style.overflow,
          overflowX: el.style.overflowX,
          overflowY: el.style.overflowY,
          maxHeight: el.style.maxHeight,
          height: el.style.height,
          width: el.style.width,
          scrollLeft: el.scrollLeft,
          scrollTop: el.scrollTop,
        });
        el.scrollLeft = 0;
        el.scrollTop = 0;
        el.style.overflow = 'visible';
        el.style.overflowX = 'visible';
        el.style.overflowY = 'visible';
        el.style.maxHeight = 'none';
        if (cs.height && cs.height !== 'auto' && el.scrollHeight > el.clientHeight + 4 && !el.classList.contains('recharts-wrapper')) {
          el.style.height = 'auto';
        }
      }
    }

    const fullWidth = Math.max(element.scrollWidth, element.clientWidth, 900);
    const fullHeight = Math.max(element.scrollHeight, element.clientHeight, 600);

    const filter = (node: any) => {
      return !node.classList?.contains('no-print') && !node.classList?.contains('print-hide');
    };

    const scale = 2;
    const imgData = await domtoimage.toPng(element, {
      filter,
      bgcolor,
      width: fullWidth * scale,
      height: fullHeight * scale,
      style: {
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
        width: `${fullWidth}px`,
        height: `${fullHeight}px`,
      },
    });

    const pdfWidth = 297;
    const pdfHeight = Math.max(210, (fullHeight * pdfWidth) / fullWidth);

    const pdf = new jsPDF({
      orientation: pdfWidth >= pdfHeight ? 'l' : 'p',
      unit: 'mm',
      format: [pdfWidth, pdfHeight],
    });

    pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
    pdf.save(`${filename}.pdf`);
  } finally {
    for (const s of savedStates) {
      s.el.style.overflow = s.overflow;
      s.el.style.overflowX = s.overflowX;
      s.el.style.overflowY = s.overflowY;
      s.el.style.maxHeight = s.maxHeight;
      s.el.style.height = s.height;
      s.el.style.width = s.width;
      s.el.scrollLeft = s.scrollLeft;
      s.el.scrollTop = s.scrollTop;
    }
  }
}
