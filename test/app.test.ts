import { describe, expect, it } from 'vitest';
import { renderChart } from '../src/chart';
import { buildGridModels } from '../src/model';
import {
  AppState,
  clearActual,
  defaultState,
  derive,
  hasHiddenRegistration,
  hiddenSummary,
  registerRow,
  registeredCount,
  resizeGrid,
  setLimit,
  setRowCells,
  toggleCell,
  toggleDraft,
  updateActual,
} from '../src/state';

function patternRow(pattern: string): (0 | 1)[] {
  return [...pattern].map((ch) => (ch === 'A' ? 0 : 1)) as (0 | 1)[];
}

function stateWith(patterns: string[], limit: number): AppState {
  const state = defaultState();
  const cols = Math.max(...patterns.map((p) => p.length));
  resizeGrid(state, patterns.length, cols);
  patterns.forEach((p, r) => {
    // 视图行按本行宽度重建，避免全尺寸存档里更宽的残留列影响渲染计数
    state.grid[r] = patternRow(p);
    setRowCells(state, r, patternRow(p));
  });
  setLimit(state, limit);
  return state;
}

describe('逐行登记业务流', () => {
  it('未登记时给出最小挂线建议，登记后建议只覆盖未织行', () => {
    const state = stateWith(['ABA', 'ABA'], 0);
    let derived = derive(state);
    expect(derived.solve.feasible).toBe(false); // 两行同列必撞，无建议
    expect(derived.solve.plans).toBeNull();

    // 放宽上限：空挂可行，建议 0 挂
    setLimit(state, 1);
    derived = derive(state);
    expect(derived.solve.feasible).toBe(true);
    expect(derived.solve.totalHooks).toBe(0);

    // 织第一行：在列 1 挂（与建议不同，照录）
    toggleDraft(state, 0, 1);
    expect(registerRow(state, 0)).toBe(true);
    expect(registeredCount(state)).toBe(1);
    derived = derive(state);
    expect(derived.solve.plans![0].hooks).toEqual([1]); // 实挂被固定
    expect(derived.solve.plans![1].hooks).toEqual([]); // 只为未织行重排
  });

  it('不能跳过首行登记', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    expect(registerRow(state, 1)).toBe(false);
    expect(registeredCount(state)).toBe(0);
  });

  it('实挂超限时核对报错、实挂保留，同时建议撤下', () => {
    const state = stateWith(['ABA', 'ABA'], 0);
    // 首行空挂登记（limit=0 下超限）
    registerRow(state, 0);
    const derived = derive(state);
    expect(derived.check.hasErrors).toBe(true);
    expect(derived.check.issues[0].overLimitSpans.length).toBeGreaterThan(0);
    expect(state.actual[0]).toEqual([]); // 实挂原样保留供更正
    expect(derived.solve.feasible).toBe(false);
    expect(derived.solve.plans).toBeNull();

    // 更正为合法挂点列 1 后，首行核对通过；但第二行同列必撞，整体仍无解
    updateActual(state, 0, [1]);
    state.drafts[0] = [1];
    const fixed = derive(state);
    expect(fixed.check.issues).toEqual([]);
    expect(fixed.solve.feasible).toBe(false);
    expect(fixed.solve.blockedAtRow).toBe(1);
  });

  it('相邻行同列实挂被核对标记，但不修改实挂', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    toggleDraft(state, 0, 1);
    registerRow(state, 0);
    toggleDraft(state, 1, 1);
    registerRow(state, 1);
    const derived = derive(state);
    expect(derived.check.adjacencyConflicts).toEqual([{ rowIndex: 1, column: 1 }]);
    expect(state.actual).toEqual([[1], [1]]);
  });

  it('撤下实挂后重新得到全图建议，格图保留', () => {
    const state = stateWith(['AABBAA'], 1);
    registerRow(state, 0);
    expect(registeredCount(state)).toBe(1);
    clearActual(state);
    expect(registeredCount(state)).toBe(0);
    const derived = derive(state);
    expect(derived.solve.feasible).toBe(true);
    expect(state.grid[0]).toEqual(patternRow('AABBAA'));
  });

  it('调整尺寸时保留重叠区域数据并补齐登记/草稿数组', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    toggleCell(state, 0, 0);
    resizeGrid(state, 3, 4);
    expect(state.grid).toHaveLength(3);
    expect(state.grid[0]).toHaveLength(4);
    expect(state.grid[0][0]).toBe(1);
    expect(state.actual).toHaveLength(3);
    expect(state.drafts).toHaveLength(3);
  });
});

describe('缩小与恢复（图外数据保留在幕后存档）', () => {
  it('缩小裁掉的行：格色与实挂留在原行列，视图不显示且不参与核对/排建议', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    toggleDraft(state, 0, 1);
    registerRow(state, 0);
    toggleDraft(state, 1, 1);
    registerRow(state, 1);
    expect(registeredCount(state)).toBe(2);

    // 缩小到 1 行：第二行整行落到图外
    resizeGrid(state, 1, 3);
    expect(state.grid).toHaveLength(1);
    expect(state.actual).toEqual([[1]]);
    expect(hasHiddenRegistration(state)).toBe(true);
    const summary = hiddenSummary(state);
    expect(summary.hiddenRows).toBe(1);
    expect(summary.hiddenHooks).toBe(0);

    // 图外数据不参与核对：相邻行同列冲突只剩 1 行无法构成，核对无错误
    const derived = derive(state);
    expect(derived.check.hasErrors).toBe(false);
    expect(derived.check.adjacencyConflicts).toEqual([]);
    expect(derived.solve.plans).toHaveLength(1);

    // 图外有登记时暂停登记下一行
    expect(registerRow(state, 1)).toBe(false);
  });

  it('只改窄：图外列上的实挂不再报错，放大后原样恢复', () => {
    // 6 针 AABBAA，limit=1：缺口列 2、3，挂列 3 合规；改窄到 3 针后列 3 落到图外
    const state = stateWith(['AABBAA'], 1);
    updateActualAfterRegister(state, [[3]]);
    let derived = derive(state);
    expect(derived.check.hasErrors).toBe(false);

    resizeGrid(state, 1, 3);
    expect(state.actual[0]).toEqual([]); // 列 3 已落到图外，可见区无实挂
    expect(hasHiddenRegistration(state)).toBe(true);
    expect(hiddenSummary(state).hiddenHooks).toBe(1);
    derived = derive(state);
    // 图外实挂不参与核对：可见部分（AAB）没有浮线，不报错
    expect(derived.check.hasErrors).toBe(false);
    // 可见窗口内仍按当前格图正常求解，不抛错
    expect(derived.solve.feasible).toBe(true);

    // 放大回去：图外实挂按原列恢复，重新参与核对
    resizeGrid(state, 1, 6);
    expect(state.actual[0]).toEqual([3]);
    expect(hasHiddenRegistration(state)).toBe(false);
    derived = derive(state);
    expect(derived.check.hasErrors).toBe(false);
  });

  it('分多次放大每次只恢复重新露出的部分，缩小期间的更正照留', () => {
    const state = stateWith(['AABBAA'], 1);
    updateActualAfterRegister(state, [[2]]); // 登记行 0，实挂列 2

    // 改窄到 3 针（列 2 仍可见），在缩小期间取消列 2 的实挂
    resizeGrid(state, 1, 3);
    expect(state.actual[0]).toEqual([2]);
    updateActual(state, 0, []);
    expect(state.actual[0]).toEqual([]);

    // 第一次放到 4 针：只新露出列 3，无隐藏实挂可恢复；更正仍在
    resizeGrid(state, 1, 4);
    expect(state.actual[0]).toEqual([]);
    expect(hasHiddenRegistration(state)).toBe(false);

    // 第二次放回 6 针：仍无隐藏实挂（列 2 的更正没有被旧数据覆盖）
    resizeGrid(state, 1, 6);
    expect(state.actual[0]).toEqual([]);

    // 格色按原行列恢复
    expect(state.grid[0]).toEqual(patternRow('AABBAA'));
  });

  it('缩小期间在可见列更正的实挂，与图外实挂合并保存，放大后一起核对', () => {
    const state = stateWith(['AABBAA'], 0);
    updateActualAfterRegister(state, [[2, 3]]);
    resizeGrid(state, 1, 3); // 列 2 可见、列 3 图外
    expect(state.actual[0]).toEqual([2]);

    // 缩小期间更正：取消列 2（图外列 3 必须保留）
    updateActual(state, 0, []);
    expect(state.store.actual[0]).toEqual([3]);

    resizeGrid(state, 1, 6);
    expect(state.actual[0]).toEqual([3]); // 图外列 3 接回，列 2 的取消照留
    const derived = derive(state);
    // limit=0 下只挂列 3，列 2 一侧的浮线超限 -> 恢复参与核对并报错
    expect(derived.check.hasErrors).toBe(true);
    expect(derived.check.issues[0].overLimitSpans.length).toBeGreaterThan(0);
  });

  it('撤下全部实挂会清掉图外登记；清空格图也重置幕后存档', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    toggleDraft(state, 0, 1);
    registerRow(state, 0);
    toggleDraft(state, 1, 1);
    registerRow(state, 1);
    resizeGrid(state, 1, 3);
    expect(hasHiddenRegistration(state)).toBe(true);

    clearActual(state);
    expect(hasHiddenRegistration(state)).toBe(false);
    expect(state.store.actual.every((h) => h === null)).toBe(true);
    expect(registeredCount(state)).toBe(0);

    // 放大后也没有残留登记
    resizeGrid(state, 2, 3);
    expect(state.actual).toEqual([null, null]);
  });

  it('幕后存档随状态保存：缩小后重建状态（模拟刷新）仍可恢复隐藏数据', () => {
    const state = stateWith(['ABA', 'ABA'], 1);
    toggleDraft(state, 0, 1);
    registerRow(state, 0);
    toggleDraft(state, 1, 1);
    registerRow(state, 1);
    resizeGrid(state, 1, 3);

    const raw = JSON.stringify(state);
    const restored = JSON.parse(raw) as AppState;
    expect(restored.store.actual[1]).toEqual([1]);
    expect(hasHiddenRegistration(restored)).toBe(true);

    resizeGrid(restored, 2, 3);
    expect(restored.actual).toEqual([[1], [1]]);
    expect(restored.grid[1]).toEqual(patternRow('ABA'));
  });
});

/** 测试辅助：直接登记给定实挂（行须紧接已登记前缀） */
function updateActualAfterRegister(state: AppState, rows: number[][]): void {
  rows.forEach((hooks) => {
    const r = registeredCount(state);
    hooks.forEach((c) => toggleDraft(state, r, c));
    registerRow(state, r);
  });
}

describe('挂线图渲染', () => {
  it('为每行输出方格、浮线与建议/实挂标记，并标注错误列', () => {
    const state = stateWith(['AABBAA', 'ABA'], 0);
    toggleDraft(state, 0, 2);
    registerRow(state, 0); // limit=0 下只挂列 2，存在超限
    const derived = derive(state);
    const rows = state.grid.map((cells, r) => ({
      cells,
      model: derived.models[r],
      plan: derived.solve.plans ? derived.solve.plans[r] : null,
      registered: r === 0,
      hooks: { suggested: [], actual: state.actual[r] },
      issue: {
        illegalColumns: [],
        overLimitColumns: r === 0 ? [3] : [],
        adjacencyColumns: [],
      },
    }));
    const svg = renderChart(rows);
    expect(svg).toContain('<svg');
    expect(svg).toContain('cell-error');
    expect(svg).toContain('hook-actual');
    expect(svg).toContain('class="float"');
    // 两行 6 列 + 3 列，rect 数量正确
    expect(svg.match(/<rect/g)).toHaveLength(9);
  });

  it('满规模 8x10 全量渲染不抛错', () => {
    const state = defaultState();
    resizeGrid(state, 8, 10);
    const models = buildGridModels(state.grid, 1);
    const svg = renderChart(
      models.map((model, r) => ({
        cells: state.grid[r],
        model,
        plan: null,
        registered: false,
        hooks: { suggested: [], actual: null },
        issue: { illegalColumns: [], overLimitColumns: [], adjacencyColumns: [] },
      })),
    );
    expect(svg).toContain('<svg');
    expect(svg.match(/<rect/g)).toHaveLength(80);
  });
});
