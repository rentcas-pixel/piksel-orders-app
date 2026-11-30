import JSZip from 'jszip';

const DRAWING_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing';
const DRAWING_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.drawing+xml';

const EMU_PER_POINT = 12700;
const EMU_PER_PIXEL = 9525;
const EMU_PER_INCH = 914400;
const MAX_DIGIT_WIDTH = 7;
/** Excel stulpelių EMU konversija šiek tiek suspaudžia — kompensuojame vertikaliai */
const LOGO_VERTICAL_SCALE = 1.3608;

export interface LogoAnchor {
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  /** Stulpelių plotis (wch) nuo fromCol iki toCol-1 */
  colWidths?: number[];
  /** Eilutės aukštis punktais */
  rowHeightPt?: number;
  /** Vertikalus mastelis (numatyta — kompensacija stulpelių EMU) */
  verticalScale?: number;
  /** Langelis, kurį pašalinti prieš įterpiant paveikslėlį (pvz. N8) */
  placeholderCell?: string;
  /** Centruoti logotipą šios eilutės viduryje */
  centerExcelRow?: number;
  /** Horizontalus lygiavimas nuo fromCol iki toCol-1 */
  horizontalAlign?: 'center' | 'right';
  /** Dešinysis kraštas lygiuojamas su šio stulpelio dešiniu kraštu (0-based) */
  alignRightToCol?: number;
  /** Centruoti horizontaliai su šio stulpelio centru (0-based) */
  alignCenterToCol?: number;
  /** Stulpelių plotis (wch) nuo A stulpelio — absoliučiam lygiavimui */
  sheetColWidthsFromA?: number[];
  /** Fiksuotas logotipo dydis colių (cx) ir eilučių (cy) EMU */
  fixedSizeInches?: { width: number; height: number };
  /** Absoliuti pozicija coliais nuo lapo kairės / viršaus */
  fixedPositionInches?: { left: number; top?: number };
  /** Dydžio ir proporcijų etalonas (pvz. standartinis N–R, 42 pt) */
  sizeReference?: {
    colWidths: number[];
    rowHeightPt: number;
    verticalScale?: number;
  };
}

interface AnchorPoint {
  col: number;
  colOff: number;
  row: number;
  rowOff: number;
}

interface LogoPlacement {
  from: AnchorPoint;
  to?: AnchorPoint;
  /** oneCellAnchor dydis EMU — tikslūs coliai */
  extCx?: number;
  extCy?: number;
}

function nextRelationshipId(relsXml: string): string {
  const ids = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((match) =>
    Number.parseInt(match[1], 10)
  );
  return `rId${Math.max(0, ...ids) + 1}`;
}

function readJpegSize(buffer: ArrayBuffer): { width: number; height: number } {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) {
    throw new Error('Logotipas nėra JPEG formato');
  }

  let offset = 2;
  while (offset + 9 < view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    const length = view.getUint16(offset + 2);
    if (marker === 0xc0 || marker === 0xc2) {
      return {
        height: view.getUint16(offset + 5),
        width: view.getUint16(offset + 7),
      };
    }
    offset += 2 + length;
  }

  throw new Error('Nepavyko nuskaityti logotipo matmenų');
}

function columnWidthToPixels(wch: number): number {
  return Math.trunc(
    ((256 * wch + Math.trunc(128 / MAX_DIGIT_WIDTH)) / 256) * MAX_DIGIT_WIDTH
  );
}

function columnWidthToEMU(wch: number): number {
  return Math.round(columnWidthToPixels(wch) * EMU_PER_PIXEL);
}

function ptToEMU(pt: number): number {
  return Math.round(pt * EMU_PER_POINT);
}

function resolveAnchorPoint(
  startCol: number,
  startRow: number,
  colWidths: number[],
  rowHeightPt: number,
  xEMU: number,
  yEMU: number
): AnchorPoint {
  let col = startCol;
  let remainingX = xEMU;

  for (let i = 0; i < colWidths.length; i++) {
    const widthEMU = columnWidthToEMU(colWidths[i]);
    if (remainingX <= widthEMU || i === colWidths.length - 1) {
      const rowHeightEMU = ptToEMU(rowHeightPt);
      let row = startRow;
      let rowOff = Math.max(0, yEMU);
      if (rowOff >= rowHeightEMU) {
        row += Math.floor(rowOff / rowHeightEMU);
        rowOff %= rowHeightEMU;
      }
      return {
        col,
        colOff: Math.min(Math.max(0, remainingX), widthEMU),
        row,
        rowOff,
      };
    }
    remainingX -= widthEMU;
    col += 1;
  }

  const rowHeightEMU = ptToEMU(rowHeightPt);
  let row = startRow;
  let rowOff = Math.max(0, yEMU);
  if (rowOff >= rowHeightEMU) {
    row += Math.floor(rowOff / rowHeightEMU);
    rowOff %= rowHeightEMU;
  }
  return { col: startCol, colOff: 0, row, rowOff };
}

function inchesToEMU(inches: number): number {
  return Math.round(inches * EMU_PER_INCH);
}

function computeLogoSize(
  imageWidth: number,
  imageHeight: number,
  colWidths: number[],
  rowHeightPt: number,
  verticalScale = LOGO_VERTICAL_SCALE
): { cx: number; cy: number } {
  const containerWidthEMU = colWidths.reduce(
    (sum, wch) => sum + columnWidthToEMU(wch),
    0
  );
  const containerHeightEMU = ptToEMU(rowHeightPt);
  const imageAspect = imageWidth / imageHeight;

  let cx: number;
  let cy: number;
  if (containerWidthEMU / containerHeightEMU > imageAspect) {
    cy = containerHeightEMU;
    cx = Math.round(cy * imageAspect);
  } else {
    cx = containerWidthEMU;
    cy = Math.round(cx / imageAspect);
  }

  cy = Math.round(cy * verticalScale);
  return { cx, cy };
}

function extendedColWidthsForSpan(
  baseWidths: number[],
  requiredSpanEMU: number
): number[] {
  const widths = [...baseWidths];
  while (
    widths.reduce((sum, wch) => sum + columnWidthToEMU(wch), 0) < requiredSpanEMU
  ) {
    widths.push(8.43);
  }
  return widths;
}

function sumColWidthsEMU(widths: number[], endColInclusive: number): number {
  return widths
    .slice(0, endColInclusive + 1)
    .reduce((sum, wch) => sum + columnWidthToEMU(wch), 0);
}

function colCenterEMU(widths: number[], colIndex: number): number {
  const leftEdge =
    colIndex > 0 ? sumColWidthsEMU(widths, colIndex - 1) : 0;
  return leftEdge + columnWidthToEMU(widths[colIndex]) / 2;
}

function absoluteLogoPlacement(
  anchor: LogoAnchor,
  rowHeightPt: number,
  leftX: number,
  yEMU: number,
  cx: number,
  cy: number
): LogoPlacement {
  const baseWidths =
    anchor.sheetColWidthsFromA ??
    Array.from({ length: 28 }, () => 8.43);
  const spanColWidths = extendedColWidthsForSpan(baseWidths, leftX + cx);
  const from = resolveAnchorPoint(0, 0, spanColWidths, rowHeightPt, leftX, yEMU);

  if (anchor.fixedSizeInches) {
    return { from, extCx: cx, extCy: cy };
  }

  return {
    from,
    to: resolveAnchorPoint(
      0,
      0,
      spanColWidths,
      rowHeightPt,
      leftX + cx,
      yEMU + cy
    ),
  };
}

function computeCenteredLogoPlacement(
  anchor: LogoAnchor,
  imageWidth: number,
  imageHeight: number
): LogoPlacement {
  if (anchor.centerExcelRow == null) {
    throw new Error('Centruotam logotipui reikia centerExcelRow');
  }

  const centerColCount = Math.max(0, anchor.toCol - anchor.fromCol);
  const centerColWidths =
    anchor.colWidths ??
    Array.from({ length: centerColCount }, () => 8.43);
  const rowHeightPt = anchor.rowHeightPt ?? 15;

  let cx: number;
  let cy: number;
  if (anchor.fixedSizeInches) {
    cx = inchesToEMU(anchor.fixedSizeInches.width);
    cy = inchesToEMU(anchor.fixedSizeInches.height);
  } else if (anchor.sizeReference) {
    ({ cx, cy } = computeLogoSize(
      imageWidth,
      imageHeight,
      anchor.sizeReference.colWidths,
      anchor.sizeReference.rowHeightPt,
      anchor.sizeReference.verticalScale ?? LOGO_VERTICAL_SCALE
    ));
  } else {
    throw new Error('Centruotam logotipui reikia fixedSizeInches arba sizeReference');
  }

  const centerRowIndex = anchor.centerExcelRow - 1;
  const centerYEMU = ptToEMU(
    centerRowIndex * rowHeightPt + rowHeightPt / 2
  );
  const rowOff = Math.round(centerYEMU - cy / 2);

  if (anchor.fixedPositionInches) {
    const leftX = inchesToEMU(anchor.fixedPositionInches.left);
    const yEMU =
      anchor.fixedPositionInches.top != null
        ? inchesToEMU(anchor.fixedPositionInches.top)
        : rowOff;
    return absoluteLogoPlacement(anchor, rowHeightPt, leftX, yEMU, cx, cy);
  }

  if (anchor.alignCenterToCol != null && anchor.sheetColWidthsFromA) {
    const centerX = colCenterEMU(
      anchor.sheetColWidthsFromA,
      anchor.alignCenterToCol
    );
    const leftX = Math.round(centerX - cx / 2);
    return absoluteLogoPlacement(anchor, rowHeightPt, leftX, rowOff, cx, cy);
  }

  if (
    anchor.horizontalAlign === 'right' &&
    anchor.alignRightToCol != null &&
    anchor.sheetColWidthsFromA
  ) {
    const rightEdgeEMU = sumColWidthsEMU(
      anchor.sheetColWidthsFromA,
      anchor.alignRightToCol
    );
    const leftX = rightEdgeEMU - cx;
    const spanColWidths = extendedColWidthsForSpan(
      anchor.sheetColWidthsFromA.slice(0, anchor.alignRightToCol + 1),
      rightEdgeEMU
    );
    const from = resolveAnchorPoint(
      0,
      0,
      spanColWidths,
      rowHeightPt,
      leftX,
      rowOff
    );

    if (anchor.fixedSizeInches) {
      return { from, extCx: cx, extCy: cy };
    }

    return {
      from,
      to: resolveAnchorPoint(
        0,
        0,
        spanColWidths,
        rowHeightPt,
        rightEdgeEMU,
        rowOff + cy
      ),
    };
  }

  const centerWidthEMU = centerColWidths.reduce(
    (sum, wch) => sum + columnWidthToEMU(wch),
    0
  );

  const colOff =
    anchor.horizontalAlign === 'right'
      ? Math.round(centerWidthEMU - cx)
      : Math.round(centerWidthEMU / 2 - cx / 2);
  const spanColWidths = extendedColWidthsForSpan(
    centerColWidths,
    Math.max(0, colOff) + cx
  );

  const from = resolveAnchorPoint(
    anchor.fromCol,
    0,
    spanColWidths,
    rowHeightPt,
    Math.max(0, colOff),
    rowOff
  );

  if (anchor.fixedSizeInches) {
    return { from, extCx: cx, extCy: cy };
  }

  return {
    from,
    to: resolveAnchorPoint(
      anchor.fromCol,
      0,
      spanColWidths,
      rowHeightPt,
      Math.max(0, colOff) + cx,
      rowOff + cy
    ),
  };
}

function computeLogoPlacement(
  anchor: LogoAnchor,
  imageWidth: number,
  imageHeight: number
): LogoPlacement {
  if (
    anchor.centerExcelRow != null &&
    (anchor.fixedSizeInches || anchor.sizeReference)
  ) {
    return computeCenteredLogoPlacement(anchor, imageWidth, imageHeight);
  }

  const colCount = Math.max(0, anchor.toCol - anchor.fromCol);
  const colWidths =
    anchor.colWidths ??
    Array.from({ length: colCount }, () => 8.43);
  const rowHeightPt = anchor.rowHeightPt ?? 15;

  const { cx, cy } = computeLogoSize(
    imageWidth,
    imageHeight,
    colWidths,
    rowHeightPt,
    anchor.verticalScale ?? LOGO_VERTICAL_SCALE
  );

  const containerWidthEMU = colWidths.reduce(
    (sum, wch) => sum + columnWidthToEMU(wch),
    0
  );
  const containerHeightEMU = ptToEMU(rowHeightPt);

  const colOff = Math.max(0, Math.round((containerWidthEMU - cx) / 2));
  const rowOff = Math.max(0, Math.round((containerHeightEMU - cy) / 2));

  return {
    from: resolveAnchorPoint(
      anchor.fromCol,
      anchor.fromRow,
      colWidths,
      rowHeightPt,
      colOff,
      rowOff
    ),
    to: resolveAnchorPoint(
      anchor.fromCol,
      anchor.fromRow,
      colWidths,
      rowHeightPt,
      colOff + cx,
      rowOff + cy
    ),
  };
}

function buildDrawingXml(placement: LogoPlacement): string {
  const { from, to, extCx, extCy } = placement;

  if (extCx != null && extCy != null) {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:oneCellAnchor>
    <xdr:from>
      <xdr:col>${from.col}</xdr:col>
      <xdr:colOff>${from.colOff}</xdr:colOff>
      <xdr:row>${from.row}</xdr:row>
      <xdr:rowOff>${from.rowOff}</xdr:rowOff>
    </xdr:from>
    <xdr:ext cx="${extCx}" cy="${extCy}"/>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="1" name="Piksel logo"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="rId1"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:oneCellAnchor>
</xdr:wsDr>`;
  }

  if (!to) {
    throw new Error('twoCellAnchor reikalauja to taško');
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from>
      <xdr:col>${from.col}</xdr:col>
      <xdr:colOff>${from.colOff}</xdr:colOff>
      <xdr:row>${from.row}</xdr:row>
      <xdr:rowOff>${from.rowOff}</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>${to.col}</xdr:col>
      <xdr:colOff>${to.colOff}</xdr:colOff>
      <xdr:row>${to.row}</xdr:row>
      <xdr:rowOff>${to.rowOff}</xdr:rowOff>
    </xdr:to>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="1" name="Piksel logo"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="0"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="rId1"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

function frozenSheetViewsXml(freezeThroughRow: number): string {
  const topLeftCell = `A${freezeThroughRow + 1}`;
  return `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${freezeThroughRow}" topLeftCell="${topLeftCell}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${topLeftCell}" sqref="${topLeftCell}"/></sheetView></sheetViews>`;
}

function applyFrozenSheetViews(sheetXml: string, freezeThroughRow: number): string {
  const sheetViews = frozenSheetViewsXml(freezeThroughRow);
  if (sheetXml.includes('<sheetViews>')) {
    return sheetXml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, sheetViews);
  }
  return sheetXml.replace('<dimension ', `${sheetViews}<dimension `);
}

export async function embedLogoInXlsx(
  xlsxBuffer: ArrayBuffer,
  logoBuffer: ArrayBuffer,
  anchor: LogoAnchor = { fromCol: 12, fromRow: 7, toCol: 19, toRow: 8 },
  freezeThroughRow?: number
): Promise<ArrayBuffer> {
  const { width, height } = readJpegSize(logoBuffer);
  const placement = computeLogoPlacement(anchor, width, height);
  const zip = await JSZip.loadAsync(xlsxBuffer);

  zip.file('xl/media/image1.jpeg', logoBuffer);

  const sheetFiles = Object.keys(zip.files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort((a, b) => {
      const na = Number((/sheet(\d+)/.exec(a) || [])[1] || 0);
      const nb = Number((/sheet(\d+)/.exec(b) || [])[1] || 0);
      return na - nb;
    });

  if (!sheetFiles.length) {
    throw new Error('Excel lapas nerastas');
  }

  let contentTypes = await zip.file('[Content_Types].xml')!.async('string');
  if (!contentTypes.includes('Extension="jpeg"') && !contentTypes.includes("Extension='jpeg'")) {
    contentTypes = contentTypes.replace(
      '</Types>',
      '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>'
    );
  }

  for (let i = 0; i < sheetFiles.length; i += 1) {
    const sheetPath = sheetFiles[i];
    const sheetIndex = Number((/sheet(\d+)/.exec(sheetPath) || [])[1] || i + 1);
    const drawingPath = `xl/drawings/drawing${sheetIndex}.xml`;
    const drawingRelsPath = `xl/drawings/_rels/drawing${sheetIndex}.xml.rels`;
    const relsPath = `xl/worksheets/_rels/sheet${sheetIndex}.xml.rels`;

    zip.file(drawingPath, buildDrawingXml(placement));
    zip.file(
      drawingRelsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.jpeg"/>
</Relationships>`
    );

    let relsXml = zip.file(relsPath)
      ? await zip.file(relsPath)!.async('string')
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;
    const drawingRelId = nextRelationshipId(relsXml);
    if (!relsXml.includes(DRAWING_REL_TYPE)) {
      relsXml = relsXml.replace(
        '</Relationships>',
        `<Relationship Id="${drawingRelId}" Type="${DRAWING_REL_TYPE}" Target="../drawings/drawing${sheetIndex}.xml"/></Relationships>`
      );
    }
    zip.file(relsPath, relsXml);

    const sheetFile = zip.file(sheetPath);
    if (!sheetFile) continue;
    let sheetXml = await sheetFile.async('string');
    if (anchor.placeholderCell) {
      const cellRef = anchor.placeholderCell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      sheetXml = sheetXml.replace(
        new RegExp(`<c r="${cellRef}"[^/]*\\/>|<c r="${cellRef}"[^>]*>[\\s\\S]*?<\\/c>`),
        ''
      );
    }
    if (!sheetXml.includes('xmlns:r=')) {
      sheetXml = sheetXml.replace(
        '<worksheet',
        '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
      );
    }
    if (!sheetXml.includes('<drawing ')) {
      sheetXml = sheetXml.replace(
        '</worksheet>',
        `<drawing r:id="${drawingRelId}"/></worksheet>`
      );
    }
    if (typeof freezeThroughRow === 'number') {
      sheetXml = applyFrozenSheetViews(sheetXml, freezeThroughRow);
    }
    zip.file(sheetPath, sheetXml);

    if (!contentTypes.includes(`/xl/drawings/drawing${sheetIndex}.xml`)) {
      contentTypes = contentTypes.replace(
        '</Types>',
        `<Override PartName="/xl/drawings/drawing${sheetIndex}.xml" ContentType="${DRAWING_CONTENT_TYPE}"/></Types>`
      );
    }
  }

  zip.file('[Content_Types].xml', contentTypes);
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}

export async function applyFreezePanesInXlsx(
  xlsxBuffer: ArrayBuffer,
  freezeThroughRow: number
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(xlsxBuffer);
  const sheetFiles = Object.keys(zip.files).filter((path) =>
    /^xl\/worksheets\/sheet\d+\.xml$/.test(path)
  );
  if (!sheetFiles.length) {
    throw new Error('Excel lapas nerastas');
  }

  for (const sheetPath of sheetFiles) {
    const sheetFile = zip.file(sheetPath);
    if (!sheetFile) continue;
    const sheetXml = applyFrozenSheetViews(
      await sheetFile.async('string'),
      freezeThroughRow
    );
    zip.file(sheetPath, sheetXml);
  }

  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}

export function downloadXlsxBuffer(buffer: ArrayBuffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Chrome numeta atsisiuntimą, jei blob URL panaikinamas iškart po click().
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
