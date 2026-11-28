/**
 * 应用状态与派生计算
 *
 * 登记规则：从首行起逐行登记；已登记行的实挂照录不改，建议只为未织行重排。
 */

import { Cell, Grid, MAX_COLS, MAX_ROWS, buildGridModels, createGrid } from './model';
import { CheckResult, SolveResult, checkActual, solve } from './solver';

export interface AppState {
  rows: number;
  cols: number;
  limit: number;
  grid: Grid;
  /** 已登记实挂：索引小于 registered 数的行有值；其余为 null */
  actual: (number[] | null)[];
  /** 登记前编辑中的挂点（每行一份草稿） */
  drafts: number[][];
}

const STORAGE_KEY = 'two-color-weave-planner:v1';

export function defaultState(): AppState {
  const rows = 4;
  const cols = 6;
  return {
    rows,
    cols,
    limit: 1,
    grid: createGrid(rows, cols),
    actual: Array(rows).fill(null),
    drafts: Array.from({ length: rows }, () => []),
  };
}

export function loadState(): AppState {
  const fallback = defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as AppState;
    if (
      typeof parsed.rows !== 'number' ||
      typeof parsed.cols !== 'number' ||
      typeof parsed.limit !== 'number' ||
      !Array.isArray(parsed.grid) ||
      !Array.isArray(parsed.actual) ||
      !Array.isArray(parsed.drafts) ||
      parsed.rows < 1 ||
      parsed.rows > MAX_ROWS ||
      parsed.cols < 1 ||
      parsed.cols > MAX_COLS ||
      parsed.grid.length !== parsed.rows ||
      parsed.grid.some((r) => r.length !== parsed.cols)
    ) {
      return fallback;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 隐私模式等场景下持久化失败不影响使用
  }
}

export function resizeGrid(state: AppState, rows: number, cols: number): void {
  const next = createGrid(rows, cols);
  for (let r = 0; r < Math.min(rows, state.rows); r++) {
    for (let c = 0; c < Math.min(cols, state.cols); c++) next[r][c] = state.grid[r][c];
  }
  state.rows = rows;
  state.cols = cols;
  state.grid = next;
  state.actual = Array.from({ length: rows }, (_, r) => state.actual[r] ?? null);
  state.drafts = Array.from({ length: rows }, (_, r) => state.drafts[r] ?? []);
}

export function toggleCell(state: AppState, r: number, c: number): void {
  state.grid[r][c] = (1 - state.grid[r][c]) as Cell;
}

export function setLimit(state: AppState, limit: number): void {
  state.limit = limit;
}

/** 已登记行数：actual 中前导非空段长度 */
export function registeredCount(state: AppState): number {
  let n = 0;
  while (n < state.actual.length && state.actual[n] !== null) n++;
  return n;
}

/** 登记下一行（必须紧接已登记行）；返回是否成功 */
export function registerRow(state: AppState, rowIndex: number): boolean {
  if (rowIndex !== registeredCount(state)) return false;
  state.actual[rowIndex] = [...state.drafts[rowIndex]].sort((a, b) => a - b);
  return true;
}

/** 修改已登记行的实挂用于更正；后续实挂原样保留 */
export function updateActual(state: AppState, rowIndex: number, hooks: number[]): void {
  if (state.actual[rowIndex] === null) return;
  state.actual[rowIndex] = [...hooks].sort((a, b) => a - b);
}

export function toggleDraft(state: AppState, rowIndex: number, column: number): void {
  const draft = state.drafts[rowIndex];
  const at = draft.indexOf(column);
  if (at >= 0) draft.splice(at, 1);
  else {
    draft.push(column);
    draft.sort((a, b) => a - b);
  }
}

/** 撤下全部实挂，重新开始登记（格图与上限保留） */
export function clearActual(state: AppState): void {
  state.actual = Array(state.rows).fill(null);
  state.drafts = Array.from({ length: state.rows }, () => []);
}

export interface Derived {
  models: ReturnType<typeof buildGridModels>;
  /** 全图建议（含固定实挂前缀）；不可行时 plans 为 null */
  solve: SolveResult;
  /** 按实挂核对整图的结果 */
  check: CheckResult;
  registered: number;
}

export function derive(state: AppState): Derived {
  const models = buildGridModels(state.grid, state.limit);
  const registered = registeredCount(state);
  const result = solve(models, state.actual);
  const check = checkActual(state.grid, models, state.actual, state.limit);
  return { models, solve: result, check, registered };
}
