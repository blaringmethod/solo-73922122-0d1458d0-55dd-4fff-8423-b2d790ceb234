import { describe, expect, it } from 'vitest';
import { renderChart } from '../src/chart';
import { buildGridModels } from '../src/model';
import {
  AppState,
  clearActual,
  defaultState,
  derive,
  registerRow,
  registeredCount,
  resizeGrid,
  setLimit,
  toggleCell,
  toggleDraft,
  updateActual,
} from '../src/state';

function patternRow(pattern: string): (0 | 1)[] {
  return [...pattern].map((ch) => (ch === 'A' ? 0 : 1)) as (0 | 1)[];
}

function stateWith(patterns: string[], limit: number): AppState {
  const state = defaultState();
  resizeGrid(state, patterns.length, patterns[0].length);
  patterns.forEach((p, r) => {
    state.grid[r] = patternRow(p);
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
