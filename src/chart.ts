/**
 * 挂线图 SVG 渲染
 * - 格图用双色方块表示，行号/列号从 1 显示。
 * - 同色相邻针之间画浮线弧线，挂住的位置落到异色针背面。
 * - 建议挂点：空心圆；实挂：实心圆；冲突/超限：红色描边。
 */

import { Cell, RowModel, runSegments } from './model';
import { RowPlan } from './solver';

export const COLORS: Record<Cell, { fill: string; name: string; float: string }> = {
  0: { fill: '#f5e6c8', name: '浅色', float: '#b8860b' },
  1: { fill: '#2f3e46', name: '深色', float: '#7fa1c3' },
};

const CELL = 44;
const PAD_X = 36;
const PAD_TOP = 28;
const PAD_BOTTOM = 30;
const ARCH_AMP: Record<Cell, number> = { 0: 10, 1: 16 };

export interface ChartHooks {
  suggested: number[];
  actual: number[] | null;
}

export interface ChartIssue {
  illegalColumns: number[];
  overLimitColumns: number[];
  adjacencyColumns: number[];
}

export interface ChartRow {
  cells: Cell[];
  model: RowModel;
  plan: RowPlan | null;
  hooks: ChartHooks;
  issue: ChartIssue;
  registered: boolean;
}

export function renderChart(rows: ChartRow[]): string {
  const cols = rows.length > 0 ? rows[0].cells.length : 0;
  const width = PAD_X * 2 + cols * CELL;
  const height = PAD_TOP + PAD_BOTTOM + rows.length * CELL;

  const parts: string[] = [
    `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="双色平织挂线图">`,
  ];

  // 列号
  for (let c = 0; c < cols; c++) {
    parts.push(
      `<text class="col-label" x="${PAD_X + c * CELL + CELL / 2}" y="${PAD_TOP - 10}">${c + 1}</text>`,
    );
  }

  rows.forEach((row, r) => {
    const top = PAD_TOP + r * CELL;
    parts.push(
      `<text class="row-label" x="${PAD_X - 10}" y="${top + CELL / 2 + 4}">${r + 1}</text>`,
    );

    // 格图方块
    row.cells.forEach((cell, c) => {
      const x = PAD_X + c * CELL;
      const marked =
        row.issue.illegalColumns.includes(c) ||
        row.issue.overLimitColumns.includes(c) ||
        row.issue.adjacencyColumns.includes(c);
      parts.push(
        `<rect class="cell cell-${cell}${marked ? ' cell-error' : ''}" ` +
          `x="${x}" y="${top}" width="${CELL}" height="${CELL}" ` +
          `data-row="${r}" data-col="${c}" rx="4"/>`,
      );
    });

    // 浮线：每个同色段按当前生效挂点切弧
    const activeHooks = row.registered ? row.hooks.actual ?? [] : row.hooks.suggested;
    for (const run of row.model.runs) {
      const first = run.positions[0];
      const last = run.positions[run.positions.length - 1];
      const hooksInRun = activeHooks.filter((c) => c > first && c < last);
      const stroke = COLORS[run.color].float;
      for (const seg of runSegments(run, hooksInRun)) {
        const x1 = PAD_X + seg.from * CELL + CELL / 2;
        const x2 = PAD_X + seg.to * CELL + CELL / 2;
        const y = top + CELL / 2 + (run.color === 0 ? -6 : 6);
        parts.push(
          `<path class="float" d="M ${x1} ${y} Q ${(x1 + x2) / 2} ${y - ARCH_AMP[run.color]} ${x2} ${y}" ` +
            `stroke="${stroke}" fill="none" stroke-width="2"/>`,
        );
      }
    }

    // 建议挂点（未织行）
    if (!row.registered) {
      for (const c of row.hooks.suggested) {
        parts.push(
          `<circle class="hook hook-suggest" cx="${PAD_X + c * CELL + CELL / 2}" ` +
            `cy="${top + CELL / 2}" r="9"/>`,
        );
      }
    }

    // 实挂点（已织行）
    if (row.registered && row.hooks.actual) {
      const bad = new Set([
        ...row.issue.illegalColumns,
        ...row.issue.overLimitColumns,
        ...row.issue.adjacencyColumns,
      ]);
      for (const c of row.hooks.actual) {
        parts.push(
          `<circle class="hook hook-actual${bad.has(c) ? ' hook-bad' : ''}" ` +
            `cx="${PAD_X + c * CELL + CELL / 2}" cy="${top + CELL / 2}" r="8"/>`,
        );
      }
    }
  });

  parts.push('</svg>');
  return parts.join('');
}
