/**
 * 双色平织挂线图 —— 纯领域模型
 *
 * 约定：
 * - 颜色用 0 / 1 表示两种色线。
 * - 列从 0 开始计数，界面显示时 +1。
 * - 某色线在本行相邻两次出现的针之间形成浮线；浮线可在中间任一异色针背面挂住，
 *   该异色针的列号称为“挂点”。
 * - 浮线长度按“跨过的未挂针数”计：两个相邻挂点（或色针与挂点）列号差 - 1。
 */

export type Cell = 0 | 1;
export type RowCells = Cell[];
export type Grid = RowCells[];

export const MAX_ROWS = 8;
export const MAX_COLS = 10;

/** 同色相邻两针构成的一段浮线；positions 恒为两个同色针列 */
export interface Run {
  color: Cell;
  positions: number[];
}

/** 一种本行挂法 */
export interface RowOption {
  /** 挂点列，升序 */
  hooks: number[];
  count: number;
}

export interface RowModel {
  rowIndex: number;
  /** 全部浮线段：每种颜色相邻两针一段，各自独立挂线 */
  runs: Run[];
  /** 全部合法挂点列：落在某段浮线两个同色针之间的异色针列 */
  legalHooks: number[];
  /** 满足浮线上限的全部挂法，按（挂点数、字典序）升序 */
  options: RowOption[];
}

export function createGrid(rows: number, cols: number): Grid {
  return Array.from({ length: rows }, () => Array<Cell>(cols).fill(0));
}

/**
 * 每种颜色的相邻两针各成一段浮线（两两配对）；
 * 相邻同色针之间没有异色针缺口，不形成浮线，跳过。
 * 段与段之间的挂线互不影响。
 */
export function runsOf(row: RowCells): Run[] {
  const runs: Run[] = [];
  for (const color of [0, 1] as const) {
    let prev = -1;
    row.forEach((cell, c) => {
      if (cell === color) {
        if (prev >= 0 && c - prev > 1) runs.push({ color, positions: [prev, c] });
        prev = c;
      }
    });
  }
  runs.sort((a, b) => a.positions[0] - b.positions[0]);
  return runs;
}

/** 枚举数组全部子集，元素保持原顺序 */
function subsets<T>(items: T[]): T[][] {
  const out: T[][] = [[]];
  for (const item of items) {
    const n = out.length;
    for (let i = 0; i < n; i++) out.push([...out[i], item]);
  }
  return out;
}

/** 一段浮线在给定挂点下的切分；span = 跨过的未挂针数 */
export function runSegments(run: Run, hooksInRun: number[]) {
  const anchors = [run.positions[0], ...hooksInRun, run.positions[1]];
  const segments: { from: number; to: number; span: number }[] = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    segments.push({ from: anchors[i], to: anchors[i + 1], span: anchors[i + 1] - anchors[i] - 1 });
  }
  return segments;
}

function lexCompare(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

/**
 * 构造单行模型：枚举合法挂点的全部子集（每行至多 10 针，挂点至多 8 个，
 * 子集至多 256 种），逐段校验浮线上限。
 */
export function buildRowModel(rowIndex: number, row: RowCells, limit: number): RowModel {
  const runs = runsOf(row);
  const legalSet = new Set<number>();
  for (const run of runs) {
    const first = run.positions[0];
    const last = run.positions[1];
    for (let c = first + 1; c < last; c++) legalSet.add(c);
  }
  const legalHooks = [...legalSet].sort((a, b) => a - b);

  const options: RowOption[] = [];
  for (const subset of subsets(legalHooks)) {
    let ok = true;
    for (const run of runs) {
      const first = run.positions[0];
      const last = run.positions[1];
      const hooksInRun = subset.filter((c) => c > first && c < last);
      for (const seg of runSegments(run, hooksInRun)) {
        if (seg.span > limit) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
    }
    if (ok) options.push({ hooks: [...subset], count: subset.length });
  }

  options.sort((a, b) => a.count - b.count || lexCompare(a.hooks, b.hooks));
  return { rowIndex, runs, legalHooks, options };
}

export function buildGridModels(grid: Grid, limit: number): RowModel[] {
  return grid.map((row, r) => buildRowModel(r, row, limit));
}

/** 在行模型中查找与给定挂点完全一致的可行挂法 */
export function findOption(model: RowModel, hooks: number[]): RowOption | undefined {
  const target = [...hooks].sort((a, b) => a - b);
  return model.options.find(
    (o) => o.hooks.length === target.length && o.hooks.every((c, i) => c === target[i]),
  );
}
