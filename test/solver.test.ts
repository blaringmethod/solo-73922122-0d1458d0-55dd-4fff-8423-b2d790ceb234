import { describe, expect, it } from 'vitest';
import { buildGridModels, buildRowModel, createGrid, runSegments } from '../src/model';
import { checkActual, conflicts, solve } from '../src/solver';

/** 把 "A B A" 这样的字符串转成 0/1 行 */
function row(pattern: string): (0 | 1)[] {
  return [...pattern].map((ch) => (ch === 'A' ? 0 : 1)) as (0 | 1)[];
}

describe('单行挂法枚举', () => {
  it('ABABAB、上限 0：四段浮线各自必须挂，最少 4 挂', () => {
    const model = buildRowModel(0, row('ABABAB'), 0);
    expect(model.legalHooks).toEqual([1, 2, 3, 4]);
    expect(model.options[0].count).toBe(4);
    expect(model.options.every((o) => o.count === 4)).toBe(true);
  });

  it('ABABAB、上限 1：相邻异色针间浮线只跨 1 针，不挂也合规，最少 0 挂', () => {
    const model = buildRowModel(0, row('ABABAB'), 1);
    expect(model.options[0].hooks).toEqual([]);
    expect(model.options[0].count).toBe(0);
  });

  it('AABBAA、上限 1：缺口跨 2 针，挂 1 针即可，列 2 或 3 二选一', () => {
    const model = buildRowModel(0, row('AABBAA'), 1);
    expect(model.legalHooks).toEqual([2, 3]);
    const oneHook = model.options.filter((o) => o.count === 1);
    expect(oneHook.map((o) => o.hooks)).toEqual([[2], [3]]);
    expect(model.options[0].count).toBe(1);
  });

  it('AABBAA、上限 0：列 2、3 都必须挂', () => {
    const model = buildRowModel(0, row('AABBAA'), 0);
    expect(model.options[0].hooks).toEqual([2, 3]);
  });

  it('同挂点数按列号字典序排序，结果确定', () => {
    const model = buildRowModel(0, row('AABBAA'), 1);
    const oneHook = model.options.filter((o) => o.count === 1);
    expect(oneHook.map((o) => o.hooks)).toEqual([[2], [3]]);
  });

  it('runSegments 的跨距 = 列号差 - 1', () => {
    const model = buildRowModel(0, row('ABA'), 9);
    const runA = model.runs.find((r) => r.color === 0)!;
    expect(runA.positions).toEqual([0, 2]);
    expect(runSegments(runA, []).map((s) => s.span)).toEqual([1]);
    expect(runSegments(runA, [1]).map((s) => s.span)).toEqual([0, 0]);
  });

  it('纯单色行没有浮线，只有 0 挂一种挂法', () => {
    const model = buildRowModel(0, row('AAAA'), 0);
    expect(model.runs).toEqual([]);
    expect(model.legalHooks).toEqual([]);
    expect(model.options).toEqual([{ hooks: [], count: 0 }]);
  });
});

describe('全图最小挂线求解', () => {
  it('两行 ABA、上限 0：唯一挂点同列相撞，判定无解', () => {
    const grid = [row('ABA'), row('ABA')];
    const result = solve(buildGridModels(grid, 0), [null, null]);
    expect(result.feasible).toBe(false);
    expect(result.plans).toBeNull();
    expect(result.blockedAtRow).toBe(1);
    expect(result.reason).toContain('相邻行');
  });

  it('两行 ABA、上限 1：可以不挂，最少 0 挂', () => {
    const grid = [row('ABA'), row('ABA')];
    const result = solve(buildGridModels(grid, 1), [null, null]);
    expect(result.feasible).toBe(true);
    expect(result.totalHooks).toBe(0);
  });

  it('两行缺口互不重叠、上限 0：各挂 2 针且异列，共 4 挂', () => {
    // 行 0：A A B B A A A —— A 浮线缺口列 2、3
    // 行 1：A A A B B A A —— A 浮线缺口列 3、4
    // 列 3 重叠，改判：求解器必须在重叠约束下找方案；
    // 取真正不重叠的两行 AABBAA 与 BBB AABB 组合不便，直接用缺口 {2,3} 与 {4,5}
    const g = [row('AABBAAAA'), row('AAAABBAA')];
    // 行0 A 位 0,1,4,5,6,7 -> 浮线 (1,4) 缺口 {2,3}
    // 行1 A 位 0,1,2,3,6,7 -> 浮线 (3,6) 缺口 {4,5}
    const models = buildGridModels(g, 0);
    const result = solve(models, [null, null]);
    expect(result.feasible).toBe(true);
    expect(result.totalHooks).toBe(4);
    expect(conflicts(result.plans![0].hooks, result.plans![1].hooks)).toBe(false);
    expect(result.plans![0].hooks).toEqual([2, 3]);
    expect(result.plans![1].hooks).toEqual([4, 5]);
  });

  it('固定首行实挂后，只为未织行重排并避开同列', () => {
    // 两行 ABA、上限 1：首行固定在列 1 实挂；
    // 第二行的空挂法与 [1] 不冲突，应选 0 挂而非跟随实挂
    const grid = [row('ABA'), row('ABA')];
    const models = buildGridModels(grid, 1);
    const result = solve(models, [[1], null]);
    expect(result.feasible).toBe(true);
    expect(result.plans![0].hooks).toEqual([1]);
    expect(result.plans![1].hooks).toEqual([]);
  });

  it('固定实挂本身超限时返回不可行并指出行号', () => {
    const grid = [row('ABA'), row('ABA')];
    const models = buildGridModels(grid, 0);
    const result = solve(models, [[], null]); // 空挂法在 limit=0 下超限
    expect(result.feasible).toBe(false);
    expect(result.blockedAtRow).toBe(0);
  });

  it('三行：固定前缀后只为未织行重排', () => {
    // 统一上限 1：行 0 ABA 固定列 1 实挂（即使空挂合规也照录），
    // 行 1 ABA 固定为空挂；行 2 AABBAA 仍需 1 挂（缺口跨 2 针）
    const grid = [row('ABA'), row('ABA'), row('AABBAA')];
    const models = buildGridModels(grid, 1);
    const result = solve(models, [[1], [], null]);
    expect(result.feasible).toBe(true);
    expect(result.plans![0].hooks).toEqual([1]);
    expect(result.plans![1].hooks).toEqual([]);
    expect(result.plans![2].count).toBe(1);
    expect(conflicts(result.plans![1].hooks, result.plans![2].hooks)).toBe(false);
  });

  it('固定前缀导致后续行无地可挂时，撤下建议并指出受阻行', () => {
    const grid = [row('ABA'), row('ABA')];
    const models = buildGridModels(grid, 0);
    const result = solve(models, [[1], null]); // 第二行只能挂列 1，与首行相撞
    expect(result.feasible).toBe(false);
    expect(result.blockedAtRow).toBe(1);
  });
});

describe('实挂核对', () => {
  it('识别超限浮线：AABBAA 在 limit=0 下只挂列 2，列 3 一侧跨距为 1', () => {
    const grid = [row('AABBAA')];
    const models = buildGridModels(grid, 0);
    const check = checkActual(grid, models, [[2]], 0);
    expect(check.hasErrors).toBe(true);
    expect(check.issues[0].overLimitSpans[0]).toMatchObject({ span: 1, limit: 0 });
  });

  it('挂在同色针列上属于非法挂点', () => {
    const grid = [row('ABA')];
    const models = buildGridModels(grid, 1);
    const check = checkActual(grid, models, [[0]], 1);
    expect(check.issues[0].illegalHooks).toEqual([0]);
  });

  it('相邻行同列实挂被标记为相邻行冲突，但实挂数据原样保留', () => {
    const grid = [row('ABA'), row('ABA')];
    const models = buildGridModels(grid, 1);
    const actual: (number[] | null)[] = [[1], [1]];
    const check = checkActual(grid, models, actual, 1);
    expect(check.adjacencyConflicts).toEqual([{ rowIndex: 1, column: 1 }]);
    expect(actual).toEqual([[1], [1]]);
  });

  it('全部合规时无错误', () => {
    const grid = [row('ABA'), row('ABA')];
    const models = buildGridModels(grid, 1);
    const check = checkActual(grid, models, [[1], []], 1);
    expect(check.hasErrors).toBe(false);
  });
});

describe('空图与边界', () => {
  it('空模型序列直接可行', () => {
    expect(solve([], []).feasible).toBe(true);
  });

  it('8 行 10 针满规模求解可正常返回', () => {
    const grid = createGrid(8, 10);
    grid.forEach((r, i) => r.forEach((_, c) => (r[c] = (c + i) % 2 === 0 ? 0 : 1)));
    const models = buildGridModels(grid, 1);
    const result = solve(models, Array(8).fill(null));
    expect(result.feasible).toBe(true);
    expect(result.plans).toHaveLength(8);
  });
});
