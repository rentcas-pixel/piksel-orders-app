import JSZip from 'jszip';
import XLSX from 'xlsx-js-style';
import {
  CampaignBundle,
  CampaignCalculator,
  CampaignOrderInput,
  CampaignScreen,
  createCampaignCalculator,
} from '@/lib/campaign-calculator';
import {
  CAMPAIGN_GRID_COL_COUNT,
  CAMPAIGN_GRID_DAY_LABELS,
  CAMPAIGN_GRID_ROW_COUNT,
  getCampaignGridCellValue,
  getCampaignGridHourLabel,
} from '@/lib/reklamos-planas-grid';
import { resolveCampaignIntensityLabel } from '@/lib/campaign-intensity';
import { buildReklamosPlanasFilename, buildPostCampaignSheetName } from '@/lib/reklamos-planas-data';
import {
  computePostCampaignDifference,
  computePostCampaignShownViews,
  POST_CAMPAIGN_EXPORT_LABEL,
} from '@/lib/reklamos-planas-post-campaign';
import { downloadXlsxBuffer, embedLogoInXlsx } from '@/lib/xlsx-embed-logo';

export type ReklamosPlanasExportMode = 'standard' | 'post-campaign';

const PIKSEL_LOGO_PATH = '/Piksel-Logotipas-juodas-RGB.jpg';
const SHEET_NAME = 'Piksel ekranų kainynas';

async function loadPikselLogoBuffer(): Promise<ArrayBuffer> {
  // Browser (hub modal): relative public URL
  if (typeof window !== 'undefined') {
    const logoResponse = await fetch(PIKSEL_LOGO_PATH);
    if (!logoResponse.ok) {
      throw new Error('Nepavyko užkrauti Piksel logotipo');
    }
    return logoResponse.arrayBuffer();
  }

  // Server (API route / scripts): skaitom iš public/
  const { readFile } = await import('fs/promises');
  const { join } = await import('path');
  const filePath = join(process.cwd(), 'public', 'Piksel-Logotipas-juodas-RGB.jpg');
  const file = await readFile(filePath);
  return file.buffer.slice(
    file.byteOffset,
    file.byteOffset + file.byteLength
  ) as ArrayBuffer;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cell = any;

/** Stulpelių indeksai (0 = A) — atitinka reference xlsx */
const COL = {
  A: 0,
  B: 1,
  C: 2,
  D: 3,
  E: 4,
  F: 5,
  G: 6,
  H: 7,
  I: 8,
  J: 9,
  K: 10,
  L: 11,
  M: 12,
  N: 13,
  R: 17,
  S: 18,
  T: 19,
  U: 20,
  V: 21,
  W: 22,
  X: 23,
  Y: 24,
  Z: 25,
  AA: 26,
  AB: 27,
} as const;

const WHITE_COLUMNS = new Set<number>([
  COL.A,
  COL.G,
  COL.K,
  COL.T,
  COL.W,
]);

const PIKSEL_ROW = 8;
const POST_CAMPAIGN_PIKSEL_ROW = 5;
const POST_CAMPAIGN_LOGO_SIZE_INCHES = {
  width: 1.56,
  height: 0.57,
} as const;
const PIKSEL_ROW_HEIGHT = 42;
const TOP_WHITE_LAST_ROW = 8;
/**
 * 48 ekranų katalogas baigiasi 105 eilutėje (10 + 48×2 − 1).
 * Balta zona nuo 106 uždažo Viso ir apačią. Jei ekranų daugiau,
 * balta zona prasideda tik po paskutinės duomenų eilutės — kitaip
 * nauji ekranai netenka rėmelių ir atrodo nušokę po lentele.
 */
const FOOTER_WHITE_FIRST_ROW = 106;
const MID_WHITE_FIRST_ROW = 34;
const MID_WHITE_LAST_ROW = 113;

const TOTALS_MERGE_COLS = [
  COL.T,
  COL.U,
  COL.V,
  COL.X,
  COL.Y,
  COL.Z,
  COL.AA,
  COL.AB,
];
const HEADER_ROW = 9;
const DATA_START_ROW = 10;
const GRID_TITLE_ROW = 15;
const GRID_DAY_HEADER_ROW = 16;
const GRID_FIRST_HOUR_ROW = 17;
const GRID_NOTE_ROW = 35;

/** Sujungimai kaip reference — ne H, U, X, AA */
const STANDARD_MERGE_COLS = [
  COL.A,
  COL.B,
  COL.C,
  COL.D,
  COL.E,
  COL.F,
  COL.G,
  COL.H,
  COL.I,
  COL.J,
  COL.V,
  COL.W,
  COL.Y,
  COL.Z,
  COL.U,
  COL.X,
  COL.AA,
  COL.AB,
];

const POST_CAMPAIGN_MERGE_COLS = [
  COL.A,
  COL.B,
  COL.C,
  COL.D,
  COL.E,
  COL.F,
  COL.G,
  COL.H,
  COL.I,
  COL.J,
  COL.U,
  COL.V,
  COL.W,
];

function getMergeCols(mode: ReklamosPlanasExportMode): number[] {
  return mode === 'post-campaign' ? POST_CAMPAIGN_MERGE_COLS : STANDARD_MERGE_COLS;
}

const COL_WIDTHS = [
  { wch: 6 },
  { wch: 21 },
  { wch: 26 },
  { wch: 19 },
  { wch: 19 },
  { wch: 16 },
  { wch: 3 },
  { wch: 16 },
  { wch: 16 },
  { wch: 19 },
  { wch: 11.27 },
  { wch: 0.45 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 3.17 },
  { wch: 12 },
  { wch: 17 },
  { wch: 15 },
  { wch: 3 },
  { wch: 15 },
  { wch: 11 },
  { wch: 18 },
  { wch: 15 },
  { wch: 17 },
];

const BORDER_COLOR = 'bfbfbf';
const HEADER_ROW_HEIGHT = 30;
/** Viena eilutė ekrano poroje / suvestinėje (2× merge); 15 pt ≈ Excel default, fit 12 pt tekstui */
const SCREEN_PAIR_ROW_HEIGHT = 15;
const GRID_BORDER_COLOR = '808080';
const SHEET_FILL = 'ffffff';
const TOTALS_DARK_FILL = '595959';
const TOTALS_DARK_FONT = 'ffffff';

function gridBorderStyle() {
  const edge = { style: 'thin', color: { rgb: GRID_BORDER_COLOR } };
  return { top: edge, bottom: edge, left: edge, right: edge };
}

function clone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const normalStyle: any = {
  font: { name: 'Open Sans', sz: 12, bold: false },
  fill: { fgColor: { rgb: SHEET_FILL } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'thin', color: { rgb: BORDER_COLOR } },
    bottom: { style: 'thin', color: { rgb: BORDER_COLOR } },
    right: { style: 'thin', color: { rgb: BORDER_COLOR } },
    left: { style: 'thin', color: { rgb: BORDER_COLOR } },
  },
};

const tableItemStyle = { ...normalStyle };
const tableHeaderStyle = {
  font: { name: 'Open Sans', sz: 12, bold: true },
  fill: { fgColor: { rgb: SHEET_FILL } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'thin', color: { rgb: BORDER_COLOR } },
    bottom: { style: 'thin', color: { rgb: BORDER_COLOR } },
    left: { style: 'thin', color: { rgb: BORDER_COLOR } },
    right: { style: 'thin', color: { rgb: BORDER_COLOR } },
  },
};

const nameActiveStyle = {
  ...tableItemStyle,
  font: { ...tableItemStyle.font, color: { rgb: '906eff' } },
};

const gridHourStyle = clone(tableItemStyle);
gridHourStyle.alignment = { horizontal: 'right', vertical: 'center' };

const gridCellStyle = clone(tableItemStyle);
gridCellStyle.font = { ...gridCellStyle.font, sz: 10 };
gridCellStyle.border = gridBorderStyle();

const gridHeaderStyle = clone(tableHeaderStyle);
gridHeaderStyle.border = gridBorderStyle();

const whiteColumnStyle = {
  font: { name: 'Open Sans', sz: 12, bold: false },
  fill: { fgColor: { rgb: SHEET_FILL } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {},
};

function applyWhiteColumnStyle(cell: Cell, col: number): Cell {
  const style = clone(cell.s || whiteColumnStyle);
  style.fill = { fgColor: { rgb: SHEET_FILL } };
  style.border = {};
  if (col === COL.K) {
    style.alignment = { ...(style.alignment || {}), horizontal: 'right', vertical: 'center' };
  }
  return { ...cell, s: style };
}

function isPostCampaignPaddingColumn(
  col: number,
  mode: ReklamosPlanasExportMode
): boolean {
  return mode === 'post-campaign' && col >= COL.X && col <= COL.AB;
}

function shouldApplyWhiteColumn(
  col: number,
  mode: ReklamosPlanasExportMode
): boolean {
  if (mode === 'post-campaign' && col >= COL.K && col <= COL.T) return false;
  if (mode === 'post-campaign' && col === COL.W) return false;
  if (WHITE_COLUMNS.has(col)) return true;
  return isPostCampaignPaddingColumn(col, mode);
}

function applyWhiteColumns(
  sheet: XLSX.WorkSheet,
  lastRow: number,
  mode: ReklamosPlanasExportMode = 'standard'
) {
  for (let row = 1; row <= lastRow; row++) {
    for (let col = 0; col <= COL.AB; col++) {
      if (!shouldApplyWhiteColumn(col, mode)) continue;
      const addr = `${colLetter(col)}${row}`;
      const existing = sheet[addr];
      if (!existing) continue;
      sheet[addr] = applyWhiteColumnStyle(existing, col);
    }
  }
}

function applyWhiteRowStyle(cell: Cell): Cell {
  const style = clone(cell.s || whiteColumnStyle);
  style.fill = { fgColor: { rgb: SHEET_FILL } };
  style.border = {};
  return { ...cell, s: style };
}

function applyWhiteRows(
  sheet: XLSX.WorkSheet,
  startRow: number,
  endRow: number
) {
  for (let row = startRow; row <= endRow; row++) {
    for (let col = 0; col <= COL.AB; col++) {
      const addr = `${colLetter(col)}${row}`;
      const existing = sheet[addr];
      if (!existing) continue;
      sheet[addr] = applyWhiteRowStyle(existing);
    }
  }
}

function applyWhiteRange(
  sheet: XLSX.WorkSheet,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number
) {
  for (let row = startRow; row <= endRow; row++) {
    for (let col = startCol; col <= endCol; col++) {
      const addr = `${colLetter(col)}${row}`;
      const existing = sheet[addr];
      if (!existing) continue;
      sheet[addr] = applyWhiteRowStyle(existing);
    }
  }
}

function tableBorderStyle() {
  const edge = { style: 'thin', color: { rgb: BORDER_COLOR } };
  return { top: edge, bottom: edge, left: edge, right: edge };
}

function ensureRangeBorders(
  sheet: XLSX.WorkSheet,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number
) {
  const border = tableBorderStyle();
  const baseStyle = { ...tableItemStyle, border };

  for (let row = startRow; row <= endRow; row++) {
    for (let col = startCol; col <= endCol; col++) {
      const existing = sheet[`${colLetter(col)}${row}`];
      if (existing) {
        const style = clone(existing.s || baseStyle);
        style.border = border;
        if (!style.fill) {
          style.fill = { fgColor: { rgb: SHEET_FILL } };
        }
        sheet[`${colLetter(col)}${row}`] = { ...existing, s: style };
      } else {
        writeCell(sheet, row, col, blankCell(baseStyle));
      }
    }
  }
}

function applyRowBottomBorder(
  sheet: XLSX.WorkSheet,
  row: number,
  startCol: number,
  endCol: number
) {
  const bottom = { style: 'thin', color: { rgb: BORDER_COLOR } };

  for (let col = startCol; col <= endCol; col++) {
    const addr = `${colLetter(col)}${row}`;
    const existing = sheet[addr];
    const style = clone(existing?.s || whiteColumnStyle);
    style.border = { ...(style.border || {}), bottom };
    if (!style.fill) {
      style.fill = { fgColor: { rgb: SHEET_FILL } };
    }
    if (existing) {
      sheet[addr] = { ...existing, s: style };
    } else {
      writeCell(sheet, row, col, blankCell(style));
    }
  }
}

function totalsDarkStyle() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const style: any = clone(tableHeaderStyle);
  style.fill = { fgColor: { rgb: TOTALS_DARK_FILL } };
  style.font = {
    name: 'Open Sans',
    sz: 12,
    bold: true,
    color: { rgb: TOTALS_DARK_FONT },
  };
  return style;
}

function applyTotalsDarkStyle(
  sheet: XLSX.WorkSheet,
  totalsRow: number,
  totalsSpacerRow: number
) {
  const style = totalsDarkStyle();
  for (const row of [totalsRow, totalsSpacerRow]) {
    for (let col = COL.Z; col <= COL.AB; col++) {
      const existing = sheet[`${colLetter(col)}${row}`];
      if (existing) {
        sheet[`${colLetter(col)}${row}`] = { ...existing, s: clone(style) };
      } else {
        writeCell(sheet, row, col, blankCell(style));
      }
    }
  }
}

function applyScreenPairRowHeights(
  sheet: XLSX.WorkSheet,
  startRow: number,
  endRow: number
) {
  if (!sheet['!rows']) sheet['!rows'] = [];
  for (let row = startRow; row <= endRow; row++) {
    sheet['!rows'][row - 1] = {
      hpt: SCREEN_PAIR_ROW_HEIGHT,
      customHeight: true,
    } as XLSX.RowInfo;
  }
}

function styledCell(
  value: string | number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  style: any,
  extra?: Partial<Cell>
): Cell {
  return { t: typeof value === 'number' ? 'n' : 's', v: value, s: clone(style), ...extra };
}

function blankCell(style = tableItemStyle): Cell {
  return styledCell(' ', style);
}

function colLetter(col: number): string {
  let n = col + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function writeCell(
  sheet: XLSX.WorkSheet,
  excelRow: number,
  col: number,
  cell: Cell | null | undefined
) {
  if (!cell || Object.keys(cell).length === 0) return;
  sheet[`${colLetter(col)}${excelRow}`] = cell;
}

function writeInfoBlock(
  sheet: XLSX.WorkSheet,
  calc: CampaignCalculator,
  order: CampaignOrderInput,
  mode: ReklamosPlanasExportMode = 'standard'
) {
  const boldRight = clone(normalStyle);
  boldRight.font.bold = true;
  boldRight.alignment = { horizontal: 'right', vertical: 'center' };
  const left = clone(normalStyle);
  left.alignment = { horizontal: 'left', vertical: 'center' };
  const italicLeft = clone(left);
  italicLeft.font = { ...italicLeft.font, italic: true };
  const period = calc.range ? `${calc.formatFrom} - ${calc.formatTo}` : '';

  const intensityLabel = resolveCampaignIntensityLabel(order);

  const rows: [string, string | number][] = [
    ['Agentūra: ', order.agency],
    ['Klientas: ', order.client],
    ['Laikotarpis: ', period],
    ['Intensyvumas: ', intensityLabel],
    ['Plano Nr.: ', `${calc.invoicePrefix}-${order.invoice_id}`],
  ];
  if (mode === 'post-campaign') {
    rows.push(['Tipas: ', 'Parodymų ataskaita']);
  } else {
    rows.push(['Klipo trukmė (s): ', order.clip_duration]);
  }

  rows.forEach(([label, value], index) => {
    const row = index + 2;
    const valueStyle =
      mode === 'post-campaign' && index === rows.length - 1 ? italicLeft : left;
    writeCell(sheet, row, COL.B, styledCell(label, boldRight));
    writeCell(
      sheet,
      row,
      COL.C,
      styledCell(value, valueStyle, typeof value === 'number' ? { t: 'n' } : {})
    );
  });
}

function writeHeaderRow(sheet: XLSX.WorkSheet, mode: ReklamosPlanasExportMode) {
  const r = HEADER_ROW;
  writeCell(sheet, r, COL.B, styledCell('Miestas', tableHeaderStyle));
  writeCell(sheet, r, COL.C, styledCell('Ekranas', tableHeaderStyle));
  writeCell(sheet, r, COL.D, styledCell('Matmenys (m)', tableHeaderStyle));
  writeCell(sheet, r, COL.E, styledCell('Parametrai (px)', tableHeaderStyle));
  writeCell(sheet, r, COL.F, styledCell('Tipas', tableHeaderStyle));
  writeCell(sheet, r, COL.H, styledCell('Pradžia', tableHeaderStyle));
  writeCell(sheet, r, COL.I, styledCell('Pabaiga', tableHeaderStyle));
  writeCell(sheet, r, COL.J, styledCell('Dienų skaičius', tableHeaderStyle));
  writeCell(sheet, r, COL.U, styledCell('Parodymų sk.', tableHeaderStyle));

  if (mode === 'post-campaign') {
    const parodytaHeaderStyle = {
      ...clone(tableHeaderStyle),
      fill: {
        patternType: 'solid',
        fgColor: { rgb: 'DDD9C4' },
      },
      font: {
        ...tableHeaderStyle.font,
        color: { rgb: '000000' },
      },
    };
    writeCell(sheet, r, COL.V, styledCell('Parodyta', parodytaHeaderStyle));
    writeCell(sheet, r, COL.W, styledCell('Skirtumas', tableHeaderStyle));
    return;
  }

  writeCell(sheet, r, COL.V, styledCell('OTS', tableHeaderStyle));
  writeCell(sheet, r, COL.X, styledCell('Klipo kaina', tableHeaderStyle));
  writeCell(sheet, r, COL.Y, styledCell('CPT', tableHeaderStyle));
  writeCell(sheet, r, COL.Z, styledCell('Kaina be PVM', tableHeaderStyle));
  writeCell(sheet, r, COL.AA, styledCell('Nuolaida', tableHeaderStyle));
  writeCell(sheet, r, COL.AB, styledCell('Kaina', tableHeaderStyle));
}

function writePikselLogoArea(sheet: XLSX.WorkSheet) {
  if (!sheet['!merges']) sheet['!merges'] = [];
  sheet['!merges'].push({
    s: { r: PIKSEL_ROW - 1, c: COL.N },
    e: { r: PIKSEL_ROW - 1, c: COL.R },
  });
  writeCell(sheet, PIKSEL_ROW, COL.N, blankCell(tableItemStyle));
  if (!sheet['!rows']) sheet['!rows'] = [];
  sheet['!rows'][PIKSEL_ROW - 1] = { hpt: PIKSEL_ROW_HEIGHT };
}

function writePostCampaignPikselLogoArea(sheet: XLSX.WorkSheet) {
  if (!sheet['!merges']) sheet['!merges'] = [];
  sheet['!merges'].push({
    s: { r: POST_CAMPAIGN_PIKSEL_ROW - 1, c: COL.V },
    e: { r: POST_CAMPAIGN_PIKSEL_ROW - 1, c: COL.W },
  });
  writeCell(sheet, POST_CAMPAIGN_PIKSEL_ROW, COL.V, blankCell(tableItemStyle));
}

/** Ekrano nuolaida kaip dalis (0–1) — iš PB screenPrices, jei yra */
function screenRowDiscountFraction(
  order: CampaignOrderInput,
  calc: CampaignCalculator,
  screen: CampaignScreen
): number {
  const saved = order.details_screen_prices?.[screen.id];
  if (saved != null && !Number.isNaN(saved)) {
    const before = calc.totalPrice(screen);
    if (before > 0) {
      return Math.max(0, Math.min(1, 1 - saved / before));
    }
  }
  return calc.getScreenDiscount(screen) / 100;
}

function writeScreenPair(
  sheet: XLSX.WorkSheet,
  order: CampaignOrderInput,
  calc: CampaignCalculator,
  screen: CampaignScreen,
  pairIndex: number,
  mode: ReklamosPlanasExportMode,
  shownViewsByScreenId?: Record<string, number>
) {
  const dataRow = DATA_START_ROW + pairIndex * 2;
  const spacerRow = dataRow + 1;
  const inactive = calc.isInactive(screen);
  const gray = clone(tableItemStyle);
  const item = inactive ? gray : tableItemStyle;
  const nameStyle = inactive ? gray : nameActiveStyle;

  writeCell(sheet, dataRow, COL.A, styledCell('-', clone(whiteColumnStyle)));
  writeCell(
    sheet,
    dataRow,
    COL.B,
    styledCell(screen.city_display || screen.city || '', item)
  );
  writeCell(
    sheet,
    dataRow,
    COL.C,
    styledCell(
      screen.name,
      nameStyle,
      screen.link ? { l: { Target: screen.link } } : {}
    )
  );
  writeCell(sheet, dataRow, COL.D, styledCell(screen.parameters || '', item));
  writeCell(sheet, dataRow, COL.E, styledCell(screen.resolution || '', item));
  writeCell(sheet, dataRow, COL.F, styledCell(screen.type || '', item));

  if (!inactive) {
    const period = calc.screenPeriod(screen);
    writeCell(sheet, dataRow, COL.H, styledCell(period.formatFrom, item));
    writeCell(sheet, dataRow, COL.I, styledCell(period.formatTo, item));
    writeCell(
      sheet,
      dataRow,
      COL.J,
      styledCell(period.days, item, { t: 'n', z: '##0' })
    );

    const plannedViews = Math.round(calc.views(screen));
    writeCell(
      sheet,
      dataRow,
      COL.U,
      styledCell(plannedViews, item, {
        t: 'n',
        z: '### ##0',
      })
    );

    if (mode === 'post-campaign') {
      const override = shownViewsByScreenId?.[screen.id];
      const shownViews =
        typeof override === 'number' && Number.isFinite(override)
          ? Math.round(override)
          : computePostCampaignShownViews(
              plannedViews,
              order.id,
              screen.id,
              order.from,
              order.to
            );
      const difference = computePostCampaignDifference(plannedViews, shownViews);
      writeCell(
        sheet,
        dataRow,
        COL.V,
        styledCell(shownViews, item, {
          t: 'n',
          z: '### ##0',
        })
      );
      writeCell(
        sheet,
        dataRow,
        COL.W,
        styledCell(difference, item, {
          t: 'n',
          z: '### ##0',
        })
      );
    } else {
      const savedPrice = order.details_screen_prices?.[screen.id];
      const useSavedPrice =
        savedPrice != null && !Number.isNaN(savedPrice);
      const discountFrac = screenRowDiscountFraction(order, calc, screen);

      writeCell(
        sheet,
        dataRow,
        COL.V,
        styledCell(calc.ots(screen), item, { t: 'n', z: '### ##0' })
      );
      writeCell(
        sheet,
        dataRow,
        COL.X,
        styledCell(calc.clipPrice(screen), item, { t: 'n', z: '0.000' })
      );
      writeCell(
        sheet,
        dataRow,
        COL.Y,
        styledCell(calc.cpt(screen), item, { t: 'n', z: '0.00' })
      );
      writeCell(
        sheet,
        dataRow,
        COL.Z,
        styledCell(calc.totalPrice(screen), item, { t: 'n', z: '## ###.#0' })
      );
      writeCell(
        sheet,
        dataRow,
        COL.AA,
        styledCell(discountFrac, item, {
          t: 'n',
          z: '#0%',
        })
      );
      const zAddr = `${colLetter(COL.Z)}${dataRow}`;
      const aaAddr = `${colLetter(COL.AA)}${dataRow}`;
      const netValue = useSavedPrice ? savedPrice : calc.discountPrice(screen);
      writeCell(sheet, dataRow, COL.AB, {
        t: 'n',
        v: netValue,
        s: clone(item),
        z: '## ###.#0',
        f: `${zAddr}*(1-${aaAddr})`,
      });
    }
  }

  const spacerCols =
    mode === 'post-campaign'
      ? [
          COL.A,
          COL.B,
          COL.C,
          COL.D,
          COL.E,
          COL.F,
          COL.G,
          COL.H,
          COL.I,
          COL.J,
          COL.U,
          COL.V,
          COL.W,
        ]
      : [
          COL.A,
          COL.B,
          COL.C,
          COL.D,
          COL.E,
          COL.F,
          COL.G,
          COL.H,
          COL.I,
          COL.J,
          COL.U,
          COL.V,
          COL.X,
          COL.Y,
          COL.Z,
          COL.AA,
          COL.AB,
        ];

  for (const col of spacerCols) {
    writeCell(sheet, spacerRow, col, blankCell());
  }
}

function writeLayoutGrid(
  sheet: XLSX.WorkSheet,
  order: CampaignOrderInput,
  viewsPerHour: number
) {
  const titleStyle = clone(tableHeaderStyle);
  titleStyle.alignment = { horizontal: 'center', vertical: 'center' };
  writeCell(
    sheet,
    GRID_TITLE_ROW,
    COL.M,
    styledCell('Išdėstymas', titleStyle)
  );
  if (!sheet['!merges']) sheet['!merges'] = [];
  sheet['!merges'].push({
    s: { r: GRID_TITLE_ROW - 1, c: COL.M },
    e: { r: GRID_TITLE_ROW - 1, c: COL.S },
  });

  CAMPAIGN_GRID_DAY_LABELS.forEach((day, index) => {
    writeCell(
      sheet,
      GRID_DAY_HEADER_ROW,
      COL.M + index,
      styledCell(day, gridHeaderStyle)
    );
  });

  for (let gridRow = 0; gridRow < CAMPAIGN_GRID_ROW_COUNT; gridRow++) {
    const excelRow = GRID_FIRST_HOUR_ROW + gridRow;
    writeCell(
      sheet,
      excelRow,
      COL.K,
      styledCell(getCampaignGridHourLabel(gridRow), gridHourStyle)
    );
    for (let col = 0; col < CAMPAIGN_GRID_COL_COUNT; col++) {
      const value = getCampaignGridCellValue(
        order.grid,
        col,
        gridRow,
        viewsPerHour
      );
      writeCell(
        sheet,
        excelRow,
        COL.M + col,
        value
          ? styledCell(value, gridCellStyle, { t: 'n' })
          : blankCell(gridCellStyle)
      );
    }
  }

  const noteStyle = clone(tableItemStyle);
  noteStyle.alignment = { horizontal: 'center', vertical: 'center' };
  writeCell(
    sheet,
    GRID_NOTE_ROW,
    COL.M,
    styledCell(`${viewsPerHour} - parodymų valandoje`, noteStyle)
  );
  sheet['!merges'].push({
    s: { r: GRID_NOTE_ROW - 1, c: COL.M },
    e: { r: GRID_NOTE_ROW - 1, c: COL.S },
  });
}

function addScreenMerges(
  sheet: XLSX.WorkSheet,
  screenCount: number,
  mode: ReklamosPlanasExportMode
) {
  if (!sheet['!merges']) sheet['!merges'] = [];
  const mergeCols = getMergeCols(mode);
  for (let i = 0; i < screenCount; i++) {
    const start = DATA_START_ROW - 1 + i * 2;
    const end = start + 1;
    for (const c of mergeCols) {
      sheet['!merges'].push({ s: { r: start, c }, e: { r: end, c } });
    }
  }
}

function writeFooterLabelRow(
  sheet: XLSX.WorkSheet,
  row: number,
  label: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  footerStyle: any
): number {
  const spacerRow = row + 1;
  const labelStyle = clone(footerStyle);
  labelStyle.alignment = { horizontal: 'right', vertical: 'center' };
  writeCell(sheet, row, COL.Z, styledCell(label, labelStyle));
  writeCell(sheet, row, COL.AA, blankCell(labelStyle));
  writeCell(sheet, spacerRow, COL.Z, blankCell(labelStyle));
  writeCell(sheet, spacerRow, COL.AA, blankCell(labelStyle));
  if (!sheet['!merges']) sheet['!merges'] = [];
  sheet['!merges'].push({
    s: { r: row - 1, c: COL.Z },
    e: { r: spacerRow - 1, c: COL.AA },
  });
  return spacerRow;
}

function writeTotals(
  sheet: XLSX.WorkSheet,
  order: CampaignOrderInput,
  calc: CampaignCalculator,
  screenPairCount: number
) {
  const totals = calc.totals();
  const firstData = DATA_START_ROW;
  const lastData = firstData + screenPairCount * 2 - 1;
  const totalsRow = lastData + 1;
  const exportScreens = calc.orderedCatalogScreens.filter(
    (screen) => !order.hidden_screens?.includes(screen.id)
  );
  let abSumValue = 0;
  let discountSum = 0;
  let pricedCount = 0;
  for (const screen of exportScreens) {
    if (calc.isInactive(screen)) continue;
    abSumValue += calc.discountPrice(screen);
    discountSum += screenRowDiscountFraction(order, calc, screen);
    pricedCount += 1;
  }
  const avgDiscount = pricedCount > 0 ? discountSum / pricedCount : 0;
  const amountFraction = totals.amountDiscount / 100;
  const periodFraction = totals.periodDiscount / 100;
  const finalValue = abSumValue * (1 - amountFraction - periodFraction);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const footerStyle: any = clone(tableHeaderStyle);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const footerDiscountStyle: any = clone(tableHeaderStyle);
  footerDiscountStyle.font = { name: 'Open Sans', sz: 12, bold: false };

  const sum = (col: number) =>
    `SUM(${colLetter(col)}${firstData}:${colLetter(col)}${lastData})`;
  const avg = (col: number) =>
    `AVERAGE(${colLetter(col)}${firstData}:${colLetter(col)}${lastData})`;

  writeCell(sheet, totalsRow, COL.T, styledCell('Viso:', footerStyle));
  writeCell(sheet, totalsRow, COL.U, {
    t: 'n',
    v: totals.views,
    s: clone(footerStyle),
    f: sum(COL.U),
    z: '### ##0',
  });
  writeCell(sheet, totalsRow, COL.V, {
    t: 'n',
    v: totals.ots,
    s: clone(footerStyle),
    f: sum(COL.V),
    z: '### ##0',
  });
  writeCell(sheet, totalsRow, COL.X, {
    t: 'n',
    v: totals.clip,
    s: clone(footerStyle),
    f: avg(COL.X),
    z: '#0.000',
  });
  writeCell(sheet, totalsRow, COL.Y, {
    t: 'n',
    v: totals.cpt,
    s: clone(footerStyle),
    f: avg(COL.Y),
    z: '0.00',
  });
  writeCell(sheet, totalsRow, COL.Z, {
    t: 'n',
    v: totals.price,
    s: clone(footerStyle),
    f: sum(COL.Z),
    z: '## ###.#0',
  });
  writeCell(sheet, totalsRow, COL.AA, {
    t: 'n',
    v: avgDiscount,
    s: clone(footerStyle),
    f: avg(COL.AA),
    z: '#0%',
  });
  writeCell(sheet, totalsRow, COL.AB, {
    t: 'n',
    v: abSumValue,
    s: clone(footerStyle),
    f: sum(COL.AB),
    z: '## ###.#0',
  });

  const totalsSpacerRow = totalsRow + 1;
  for (const col of TOTALS_MERGE_COLS) {
    writeCell(sheet, totalsSpacerRow, col, blankCell(footerStyle));
  }
  if (!sheet['!merges']) sheet['!merges'] = [];
  for (const col of TOTALS_MERGE_COLS) {
    sheet['!merges'].push({
      s: { r: totalsRow - 1, c: col },
      e: { r: totalsSpacerRow - 1, c: col },
    });
  }

  if (calc.hasViaductScreens) return;

  const amountRow = lastData + 3;
  writeFooterLabelRow(sheet, amountRow, 'Apimties Nuolaida', footerDiscountStyle);
  writeCell(
    sheet,
    amountRow,
    COL.AB,
    styledCell(totals.amountDiscount / 100, footerDiscountStyle, { t: 'n', z: '#0%' })
  );
  writeCell(sheet, amountRow + 1, COL.AB, blankCell(footerDiscountStyle));
  sheet['!merges'].push({
    s: { r: amountRow - 1, c: COL.AB },
    e: { r: amountRow, c: COL.AB },
  });

  const periodRow = lastData + 5;
  writeFooterLabelRow(sheet, periodRow, 'Laikotarpio Nuolaida', footerDiscountStyle);
  writeCell(
    sheet,
    periodRow,
    COL.AB,
    styledCell(totals.periodDiscount / 100, footerDiscountStyle, { t: 'n', z: '#0%' })
  );
  writeCell(sheet, periodRow + 1, COL.AB, blankCell(footerDiscountStyle));
  sheet['!merges'].push({
    s: { r: periodRow - 1, c: COL.AB },
    e: { r: periodRow, c: COL.AB },
  });

  const finalRow = lastData + 7;
  const abSum = `${colLetter(COL.AB)}${totalsRow}`;
  const abAmount = `${colLetter(COL.AB)}${amountRow}`;
  const abPeriod = `${colLetter(COL.AB)}${periodRow}`;
  writeFooterLabelRow(sheet, finalRow, 'Galutinė Kaina', footerDiscountStyle);
  writeCell(sheet, finalRow, COL.AB, {
    t: 'n',
    v: finalValue,
    s: clone(footerDiscountStyle),
    z: '## ###.#0',
    f: `${abSum}*(1-${abAmount}-${abPeriod})`,
  });
  writeCell(sheet, finalRow + 1, COL.AB, blankCell(footerDiscountStyle));
  sheet['!merges'].push({
    s: { r: finalRow - 1, c: COL.AB },
    e: { r: finalRow, c: COL.AB },
  });
}

function writePostCampaignTotals(
  sheet: XLSX.WorkSheet,
  screenPairCount: number
) {
  const firstData = DATA_START_ROW;
  const lastData = firstData + screenPairCount * 2 - 1;
  const totalsRow = lastData + 1;
  const totalsSpacerRow = totalsRow + 1;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const footerStyle: any = clone(tableHeaderStyle);

  const sum = (col: number) =>
    `SUM(${colLetter(col)}${firstData}:${colLetter(col)}${lastData})`;
  const uAddr = `${colLetter(COL.U)}${totalsRow}`;
  const vAddr = `${colLetter(COL.V)}${totalsRow}`;

  writeCell(sheet, totalsRow, COL.J, styledCell('Viso:', footerStyle));
  writeCell(sheet, totalsRow, COL.U, {
    t: 'n',
    s: clone(footerStyle),
    f: sum(COL.U),
    z: '### ##0',
  });
  writeCell(sheet, totalsRow, COL.V, {
    t: 'n',
    s: clone(footerStyle),
    f: sum(COL.V),
    z: '### ##0',
  });
  writeCell(sheet, totalsRow, COL.W, {
    t: 'n',
    s: clone(footerStyle),
    z: '### ##0',
    f: `${vAddr}-${uAddr}`,
  });

  const mergeCols = [COL.J, COL.U, COL.V, COL.W];
  for (const col of mergeCols) {
    writeCell(sheet, totalsSpacerRow, col, blankCell(footerStyle));
  }
  if (!sheet['!merges']) sheet['!merges'] = [];
  for (const col of mergeCols) {
    sheet['!merges'].push({
      s: { r: totalsRow - 1, c: col },
      e: { r: totalsSpacerRow - 1, c: col },
    });
  }
}

function hideColumnsKToT(colWidths: { wch: number; hidden?: boolean }[]) {
  for (let col = COL.K; col <= COL.T; col++) {
    colWidths[col] = { wch: 0, hidden: true };
  }
}

function buildExportColWidths(
  mode: ReklamosPlanasExportMode
): { wch: number; hidden?: boolean }[] {
  const colWidths = COL_WIDTHS.map((col) => ({ ...col }));
  if (mode === 'post-campaign') {
    colWidths[COL.V] = { ...colWidths[COL.U] };
    colWidths[COL.W] = { ...colWidths[COL.U] };
    hideColumnsKToT(colWidths);
    applyPostCampaignPaddingColumnWidths(colWidths);
  }
  return colWidths;
}

function applyPostCampaignPaddingColumnWidths(
  colWidths: { wch: number; hidden?: boolean }[]
) {
  for (let col = COL.X; col <= COL.AB; col++) {
    colWidths[col] = { wch: 8.43 };
  }
}

function buildWorksheet(
  calc: CampaignCalculator,
  order: CampaignOrderInput,
  mode: ReklamosPlanasExportMode = 'standard',
  shownViewsByScreenId?: Record<string, number>
): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};

  writeInfoBlock(sheet, calc, order, mode);
  writeHeaderRow(sheet, mode);
  if (mode === 'post-campaign') {
    writePostCampaignPikselLogoArea(sheet);
  } else {
    writePikselLogoArea(sheet);
  }

  const exportScreens = calc.orderedCatalogScreens.filter(
    (s) => !order.hidden_screens?.includes(s.id)
  );

  exportScreens.forEach((screen, index) => {
    writeScreenPair(sheet, order, calc, screen, index, mode, shownViewsByScreenId);
  });

  addScreenMerges(sheet, exportScreens.length, mode);
  if (mode !== 'post-campaign') {
    writeLayoutGrid(sheet, order, calc.getViewsPerHour());
  }

  const lastDataRow = DATA_START_ROW + exportScreens.length * 2 - 1;
  ensureRangeBorders(sheet, HEADER_ROW, lastDataRow, COL.B, COL.F);
  ensureRangeBorders(sheet, HEADER_ROW, lastDataRow, COL.H, COL.J);
  if (mode === 'post-campaign') {
    ensureRangeBorders(sheet, HEADER_ROW, lastDataRow, COL.U, COL.W);
  } else {
    ensureRangeBorders(sheet, HEADER_ROW, lastDataRow, COL.U, COL.V);
    ensureRangeBorders(sheet, HEADER_ROW, lastDataRow, COL.X, COL.AB);
  }

  if (mode === 'post-campaign') {
    writePostCampaignTotals(sheet, exportScreens.length);
  } else {
    writeTotals(sheet, order, calc, exportScreens.length);
  }

  const contentLastRow =
    mode === 'post-campaign'
      ? DATA_START_ROW + exportScreens.length * 2 + 2
      : DATA_START_ROW + exportScreens.length * 2 + 8;
  applyWhiteColumns(sheet, contentLastRow, mode);
  applyWhiteRows(sheet, 1, TOP_WHITE_LAST_ROW);
  if (mode !== 'post-campaign') {
    applyWhiteRange(sheet, HEADER_ROW, GRID_TITLE_ROW, COL.K, COL.T);
    applyWhiteRange(
      sheet,
      MID_WHITE_FIRST_ROW,
      Math.max(MID_WHITE_LAST_ROW, lastDataRow),
      COL.K,
      COL.T
    );
    ensureRangeBorders(sheet, GRID_TITLE_ROW, GRID_TITLE_ROW, COL.M, COL.S);
  }
  const footerWhiteFirstRow = Math.max(FOOTER_WHITE_FIRST_ROW, lastDataRow + 1);
  applyWhiteRows(sheet, footerWhiteFirstRow, contentLastRow);

  const totalsRow = lastDataRow + 1;
  const totalsSpacerRow = totalsRow + 1;
  const footerLastRow =
    mode === 'post-campaign' ? lastDataRow + 2 : lastDataRow + 8;
  if (mode !== 'post-campaign') {
    applyTotalsDarkStyle(sheet, totalsRow, totalsSpacerRow);
  }
  if (mode === 'post-campaign') {
    applyRowBottomBorder(sheet, totalsSpacerRow, COL.J, COL.W);
  } else {
    applyRowBottomBorder(sheet, totalsSpacerRow, COL.T, COL.AB);
    for (const spacerRow of [
      lastDataRow + 4,
      lastDataRow + 6,
      lastDataRow + 8,
    ]) {
      applyRowBottomBorder(sheet, spacerRow, COL.Z, COL.AB);
    }
  }

  if (!sheet['!rows']) sheet['!rows'] = [];
  applyScreenPairRowHeights(sheet, DATA_START_ROW, footerLastRow);
  if (mode !== 'post-campaign') {
    const pikselRowHeight = sheet['!rows'][PIKSEL_ROW - 1];
    if (pikselRowHeight) {
      sheet['!rows'][PIKSEL_ROW - 1] = pikselRowHeight;
    }
  }
  sheet['!rows'][HEADER_ROW - 1] = {
    hpt: HEADER_ROW_HEIGHT,
    customHeight: true,
  } as XLSX.RowInfo;

  sheet['!ref'] = `A1:${colLetter(COL.AB)}${contentLastRow}`;
  sheet['!cols'] = buildExportColWidths(mode);
  return sheet;
}

export const COMBINED_EXPORT_PARTNER_LABEL = 'Bendras';

export type ReklamosPlanasWave = { from: string; to: string };

export interface ExportReklamosPlanasParams {
  order: CampaignOrderInput;
  /** null — visi tiekėjai viename faile */
  partnerId: string | null;
  partnerName?: string;
  screens: CampaignScreen[];
  bundles: CampaignBundle[];
  mode?: ReklamosPlanasExportMode;
  /** Kampanijos bangos — po sheet’ą kiekvienai (Hub dizainas) */
  waves?: ReklamosPlanasWave[];
  /** Realūs parodymai (screenId → count), pvz. Panorama iš playerio */
  shownViewsByScreenId?: Record<string, number>;
}

function sanitizeExcelSheetName(name: string): string {
  return String(name || '')
    .replace(/[:\\/?*\[\]]/g, '-')
    .trim()
    .slice(0, 31);
}

function uniqueExcelSheetName(used: Set<string>, desired: string): string {
  let name = sanitizeExcelSheetName(desired) || 'Lapas';
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${n})`;
    name = `${sanitizeExcelSheetName(desired).slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    n += 1;
  }
  used.add(name.toLowerCase());
  return name;
}

function intersectIsoDateRanges(
  fromA: string,
  toA: string,
  fromB: string,
  toB: string
): { from: string; to: string } | null {
  const aFrom = String(fromA || '').trim();
  const aTo = String(toA || '').trim();
  const bFrom = String(fromB || '').trim();
  const bTo = String(toB || '').trim();
  const from = !aFrom ? bFrom : !bFrom ? aFrom : aFrom > bFrom ? aFrom : bFrom;
  const to = !aTo ? bTo : !bTo ? aTo : aTo < bTo ? aTo : bTo;
  if (!from || !to || from > to) return null;
  return { from, to };
}

function orderForWave(
  order: CampaignOrderInput,
  wave: ReklamosPlanasWave
): CampaignOrderInput {
  const waveFrom = String(wave.from || '').trim();
  const waveTo = String(wave.to || '').trim();
  const clippedPeriods: NonNullable<CampaignOrderInput['details_screen_periods']> =
    {};
  const sourcePeriods = order.details_screen_periods || {};
  for (const screenId of order.screens || []) {
    const id = String(screenId);
    const override = sourcePeriods[id];
    if (override?.from && override?.to) {
      const clipped = intersectIsoDateRanges(
        override.from,
        override.to,
        waveFrom,
        waveTo
      );
      if (clipped) clippedPeriods[id] = clipped;
    }
  }
  return {
    ...order,
    from: waveFrom,
    to: waveTo,
    details_screen_periods: Object.keys(clippedPeriods).length
      ? clippedPeriods
      : undefined,
    // Perskaičiuoti kainas bangai (ne viso envelope locked totals)
    details_final_price: undefined,
    details_total: undefined,
    details_screen_prices: undefined,
  };
}

export function buildReklamosPlanasXlsxFilename(
  order: CampaignOrderInput,
  calc: CampaignCalculator,
  partnerName?: string
): string {
  return buildReklamosPlanasFilename(
    order,
    calc.invoicePrefix,
    'xlsx',
    partnerName
  );
}

export async function buildReklamosPlanasXlsxBuffer(
  params: ExportReklamosPlanasParams
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const {
    order,
    partnerId,
    partnerName,
    screens,
    bundles,
    mode = 'standard',
    waves,
    shownViewsByScreenId,
  } = params;

  const baseCalc = createCampaignCalculator(order, screens, bundles, partnerId);
  if (baseCalc.hasViaductScreens) {
    throw new Error('Viadukų užsakymų eksportas dar neįdiegtas — naudokite skaičiuoklę.');
  }

  const workbook = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const waveList = (waves || [])
    .map((wave) => ({
      from: String(wave.from || '').trim(),
      to: String(wave.to || '').trim(),
    }))
    .filter((wave) => wave.from && wave.to && wave.from <= wave.to);

  if (mode === 'post-campaign' || waveList.length === 0) {
    const calc = baseCalc;
    const sheet = buildWorksheet(calc, order, mode, shownViewsByScreenId);
    const sheetName =
      mode === 'post-campaign'
        ? uniqueExcelSheetName(usedNames, buildPostCampaignSheetName(order))
        : uniqueExcelSheetName(
            usedNames,
            order.from && order.to
              ? `${order.from} - ${order.to}`
              : SHEET_NAME
          );
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  } else {
    for (const wave of waveList) {
      const waveOrder = orderForWave(order, wave);
      const calc = createCampaignCalculator(
        waveOrder,
        screens,
        bundles,
        partnerId
      );
      const sheet = buildWorksheet(calc, waveOrder, mode, shownViewsByScreenId);
      const sheetName = uniqueExcelSheetName(
        usedNames,
        `${wave.from} - ${wave.to}`
      );
      XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
    }
  }

  const filename = buildReklamosPlanasXlsxFilename(order, baseCalc, partnerName);
  const xlsxBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
    compression: false,
  });
  const logoBuffer = await loadPikselLogoBuffer();
  const buffer =
    mode === 'post-campaign'
      ? await embedLogoInXlsx(
          xlsxBuffer,
          logoBuffer,
          {
            fromCol: 0,
            fromRow: 0,
            toCol: 1,
            toRow: POST_CAMPAIGN_PIKSEL_ROW,
            rowHeightPt: SCREEN_PAIR_ROW_HEIGHT,
            centerExcelRow: POST_CAMPAIGN_PIKSEL_ROW,
            alignCenterToCol: COL.W,
            sheetColWidthsFromA: buildExportColWidths('post-campaign').map((col) => col.wch),
            fixedSizeInches: {
              width: POST_CAMPAIGN_LOGO_SIZE_INCHES.width,
              height: POST_CAMPAIGN_LOGO_SIZE_INCHES.height,
            },
            placeholderCell: `${colLetter(COL.V)}${POST_CAMPAIGN_PIKSEL_ROW}`,
          },
          HEADER_ROW
        )
      : await embedLogoInXlsx(
          xlsxBuffer,
          logoBuffer,
          {
            fromCol: COL.N,
            fromRow: PIKSEL_ROW - 1,
            toCol: COL.R + 1,
            toRow: PIKSEL_ROW,
            colWidths: COL_WIDTHS.slice(COL.N, COL.R + 1).map((col) => col.wch),
            rowHeightPt: PIKSEL_ROW_HEIGHT,
            placeholderCell: `${colLetter(COL.N)}${PIKSEL_ROW}`,
          },
          HEADER_ROW
        );

  return { buffer, filename };
}

export async function downloadReklamosPlanas(params: ExportReklamosPlanasParams) {
  const { buffer, filename } = await buildReklamosPlanasXlsxBuffer(params);
  downloadXlsxBuffer(buffer, filename);
}

export async function downloadReklamosPlanasCombined(
  params: Omit<ExportReklamosPlanasParams, 'partnerId' | 'partnerName'>
) {
  await downloadReklamosPlanas({
    ...params,
    partnerId: null,
  });
}

export async function downloadReklamosPlanasPostCampaign(
  params: Omit<ExportReklamosPlanasParams, 'partnerId' | 'partnerName' | 'mode'>
) {
  await downloadReklamosPlanas({
    ...params,
    partnerId: null,
    partnerName: `${COMBINED_EXPORT_PARTNER_LABEL}-${POST_CAMPAIGN_EXPORT_LABEL}`,
    mode: 'post-campaign',
  });
}

export interface ExportReklamosPlanasZipParams {
  order: CampaignOrderInput;
  screens: CampaignScreen[];
  bundles: CampaignBundle[];
  partners: { id: string; name: string }[];
}

function uniqueZipEntryName(filename: string, used: Set<string>): string {
  if (!used.has(filename)) {
    used.add(filename);
    return filename;
  }
  const dot = filename.lastIndexOf('.');
  const base = dot >= 0 ? filename.slice(0, dot) : filename;
  const ext = dot >= 0 ? filename.slice(dot) : '';
  let n = 2;
  let candidate = `${base} (${n})${ext}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${base} (${n})${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function downloadZipBuffer(buffer: ArrayBuffer, filename: string) {
  const blob = new Blob([buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadReklamosPlanasZip(
  params: ExportReklamosPlanasZipParams
): Promise<void> {
  const { order, screens, bundles, partners } = params;
  if (partners.length === 0) {
    throw new Error('Nėra partnerių eksportui.');
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const partner of partners) {
    const { buffer, filename } = await buildReklamosPlanasXlsxBuffer({
      order,
      partnerId: partner.id,
      partnerName: partner.name,
      screens,
      bundles,
    });
    zip.file(uniqueZipEntryName(filename, usedNames), buffer);
  }

  const calc = createCampaignCalculator(
    order,
    screens,
    bundles,
    partners[0].id
  );
  const zipFilename = buildReklamosPlanasFilename(
    order,
    calc.invoicePrefix,
    'xlsx'
  ).replace(/\.xlsx$/i, '.zip');

  const zipBuffer = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
  });
  downloadZipBuffer(zipBuffer, zipFilename);
}

export { toCampaignOrderInput, toCampaignScreen } from '@/lib/reklamos-planas-data';
