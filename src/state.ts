/**
 * 应用状态与派生计算
 *
 * 登记规则：从首行起逐行登记；已登记行的实挂照录不改，建议只为未织行重排。
 *
 * 尺寸调整规则：
 * - 缩小格图只裁“可见窗口”，被裁掉的格色、草稿与实挂保留在全尺寸幕后存档
 *   （store，恒为 MAX_ROWS × MAX_COLS）中，不显示、不参与核对与排建议。
 * - 放大格图时仅把重新落入窗口的存档数据恢复回来；分多次放大时每次只恢复
 *   当次新露出的部分，缩小期间对可见部分的更正始终保留。
 * - 图外仍有已登记行或实挂点时，暂停登记下一行，由界面提示先放大格图。
 * - 撤下全部实挂会同时清空可见与图外（存档）的登记。
 */

import { Cell, Grid, MAX_COLS, MAX_ROWS, buildGridModels, createGrid } from './model';
import { CheckResult, SolveResult, checkActual, solve } from './solver';

/** 幕后存档：恒为全尺寸，保存可能被缩小裁到图外的数据 */
export interface GridStore {
  grid: Grid;
  actual: (number[] | null)[];
  drafts: number[][];
}

export interface AppState {
  rows: number;
  cols: number;
  limit: number;
  /** 可见窗口内的格图（rows × cols），求解、核对与渲染都只基于它 */
  grid: Grid;
  /** 可见窗口内的已登记实挂：索引小于 registered 数的行有值；其余为 null */
  actual: (number[] | null)[];
  /** 可见窗口内、登记前编辑中的挂点（每行一份草稿） */
  drafts: number[][];
  /** 全尺寸幕后存档：缩小后图外数据的唯一保存处，随 localStorage 持久化 */
  store: GridStore;
}

const STORAGE_KEY = 'two-color-weave-planner:v1';

/** 构造全尺寸空存档 */
function createStore(): GridStore {
  return {
    grid: createGrid(MAX_ROWS, MAX_COLS),
    actual: Array(MAX_ROWS).fill(null),
    drafts: Array.from({ length: MAX_ROWS }, () => []),
  };
}

/** 由全尺寸存档裁剪出 rows × cols 的可见窗口 */
function viewFromStore(store: GridStore, rows: number, cols: number): Pick<AppState, 'grid' | 'actual' | 'drafts'> {
  return {
    grid: store.grid.slice(0, rows).map((line) => line.slice(0, cols)),
    actual: store.actual.slice(0, rows).map((hooks) => (hooks ? hooks.filter((c) => c < cols) : null)),
    drafts: store.drafts.slice(0, rows).map((hooks) => hooks.filter((c) => c < cols)),
  };
}

export function defaultState(): AppState {
  const rows = 4;
  const cols = 6;
  const store = createStore();
  return {
    rows,
    cols,
    limit: 1,
    store,
    ...viewFromStore(store, rows, cols),
  };
}

/** 旧版本（无 store 字段）状态迁移：把可见数据回填成全尺寸存档 */
function migrate(parsed: AppState): AppState {
  const store = createStore();
  for (let r = 0; r < parsed.rows && r < MAX_ROWS; r++) {
    for (let c = 0; c < parsed.cols && c < MAX_COLS; c++) {
      store.grid[r][c] = parsed.grid[r][c];
    }
  }
  parsed.actual.forEach((hooks, r) => {
    if (r < MAX_ROWS && hooks) store.actual[r] = hooks.filter((c) => c < MAX_COLS).sort((a, b) => a - b);
  });
  parsed.drafts.forEach((hooks, r) => {
    if (r < MAX_ROWS) store.drafts[r] = hooks.filter((c) => c < MAX_COLS).sort((a, b) => a - b);
  });
  return {
    rows: parsed.rows,
    cols: parsed.cols,
    limit: parsed.limit,
    store,
    ...viewFromStore(store, parsed.rows, parsed.cols),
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
    if (!parsed.store || !Array.isArray(parsed.store.grid)) return migrate(parsed);
    const store = parsed.store;
    if (
      store.grid.length !== MAX_ROWS ||
      store.grid.some((r) => r.length !== MAX_COLS) ||
      store.actual.length !== MAX_ROWS ||
      store.drafts.length !== MAX_ROWS
    ) {
      return migrate(parsed);
    }
    // 始终以存档为准重裁窗口，保证视图与存档一致（含旧版本残留的越界实挂清理）
    return {
      rows: parsed.rows,
      cols: parsed.cols,
      limit: parsed.limit,
      store,
      ...viewFromStore(store, parsed.rows, parsed.cols),
    };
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

/**
 * 调整格图尺寸：只移动可见窗口，幕后存档不动。
 * 缩小：图外数据留在存档中暂时不显示；放大：从存档恢复重新露出的部分。
 */
export function resizeGrid(state: AppState, rows: number, cols: number): void {
  const view = viewFromStore(state.store, rows, cols);
  state.rows = rows;
  state.cols = cols;
  state.grid = view.grid;
  state.actual = view.actual;
  state.drafts = view.drafts;
}

export function toggleCell(state: AppState, r: number, c: number): void {
  const next = (1 - state.grid[r][c]) as Cell;
  state.grid[r][c] = next;
  state.store.grid[r][c] = next;
}

/** 直接写入某行格色（测试与批量录入用），视图与幕后存档同步 */
export function setRowCells(state: AppState, r: number, cells: Cell[]): void {
  cells.forEach((cell, c) => {
    state.grid[r][c] = cell;
    state.store.grid[r][c] = cell;
  });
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

/** 图外（幕后存档中、当前窗口之外）是否还有已登记行或实挂点 */
export function hasHiddenRegistration(state: AppState): boolean {
  const { rows, cols } = state;
  for (let r = 0; r < MAX_ROWS; r++) {
    const hooks = state.store.actual[r];
    if (!hooks) continue;
    if (r >= rows) return true; // 整行都在图外的已登记行
    if (hooks.some((c) => c >= cols)) return true; // 落在图外列上的实挂点
  }
  return false;
}

export interface HiddenSummary {
  /** 图外已登记（整行在窗口之外）的行数 */
  hiddenRows: number;
  /** 落在图外列上的实挂点总数 */
  hiddenHooks: number;
  /** 图外是否还留有格色（B 色针），仅用于轻提示 */
  hiddenCells: boolean;
}

export function hiddenSummary(state: AppState): HiddenSummary {
  const { rows, cols } = state;
  let hiddenRows = 0;
  let hiddenHooks = 0;
  let hiddenCells = false;
  for (let r = 0; r < MAX_ROWS; r++) {
    if (r >= rows) {
      if (state.store.actual[r]) hiddenRows++;
      for (let c = 0; c < MAX_COLS; c++) if (state.store.grid[r][c] === 1) hiddenCells = true;
    } else {
      for (let c = cols; c < MAX_COLS; c++) if (state.store.grid[r][c] === 1) hiddenCells = true;
    }
    const hooks = state.store.actual[r];
    if (hooks && r < rows) hiddenHooks += hooks.filter((c) => c >= cols).length;
  }
  return { hiddenRows, hiddenHooks, hiddenCells };
}

/**
 * 登记下一行（必须紧接已登记行）；返回是否成功。
 * 图外仍有已登记行或实挂点时暂停登记，需先放大格图把数据接回来。
 */
export function registerRow(state: AppState, rowIndex: number): boolean {
  if (rowIndex !== registeredCount(state)) return false;
  if (hasHiddenRegistration(state)) return false;
  const hooks = [...state.drafts[rowIndex]].sort((a, b) => a - b);
  state.actual[rowIndex] = hooks;
  state.store.actual[rowIndex] = [...hooks];
  return true;
}

/** 把某行可见挂点写回，同时合并保留该行落在图外列上的挂点（缩小期间更正照留） */
function mergeVisibleHooks(
  state: AppState,
  rowIndex: number,
  visibleHooks: number[],
  target: 'actual' | 'drafts',
): void {
  const kept = (state.store[target][rowIndex] ?? []).filter((c) => c >= state.cols);
  const merged = [...visibleHooks, ...kept].sort((a, b) => a - b);
  state.store[target][rowIndex] = merged;
  if (target === 'actual') state.actual[rowIndex] = [...visibleHooks].sort((a, b) => a - b);
  else state.drafts[rowIndex] = [...visibleHooks].sort((a, b) => a - b);
}

/** 用可见草稿覆盖视图草稿，并把图外列上的草稿列合并保留在幕后存档中 */
export function syncVisibleDraft(state: AppState, rowIndex: number, visibleHooks: number[]): void {
  mergeVisibleHooks(state, rowIndex, visibleHooks, 'drafts');
}

/** 修改已登记行的实挂用于更正；图外列上的实挂原样保留，后续实挂不动 */
export function updateActual(state: AppState, rowIndex: number, hooks: number[]): void {
  if (state.actual[rowIndex] === null) return;
  mergeVisibleHooks(state, rowIndex, hooks, 'actual');
}

export function toggleDraft(state: AppState, rowIndex: number, column: number): void {
  const draft = state.drafts[rowIndex];
  const at = draft.indexOf(column);
  if (at >= 0) draft.splice(at, 1);
  else {
    draft.push(column);
    draft.sort((a, b) => a - b);
  }
  mergeVisibleHooks(state, rowIndex, draft, 'drafts');
}

/** 撤下全部实挂，重新开始登记（格图与上限保留）；图外登记一并清掉 */
export function clearActual(state: AppState): void {
  state.actual = Array(state.rows).fill(null);
  state.drafts = Array.from({ length: state.rows }, () => []);
  state.store.actual = Array(MAX_ROWS).fill(null);
  state.store.drafts = Array.from({ length: MAX_ROWS }, () => []);
}

export interface Derived {
  models: ReturnType<typeof buildGridModels>;
  /** 全图建议（含固定实挂前缀）；不可行时 plans 为 null */
  solve: SolveResult;
  /** 按实挂核对整图的结果 */
  check: CheckResult;
  registered: number;
}

/** 派生计算只基于可见窗口：图外数据不参与核对与排建议 */
export function derive(state: AppState): Derived {
  const models = buildGridModels(state.grid, state.limit);
  const registered = registeredCount(state);
  const result = solve(models, state.actual);
  const check = checkActual(state.grid, models, state.actual, state.limit);
  return { models, solve: result, check, registered };
}
