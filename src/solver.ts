/**
 * 挂线求解器
 *
 * - 目标：全图挂线总数最少。
 * - 约束：相邻行不能在同列挂线。
 * - 从首行逐行登记实挂后，只为尚未织的行重新求解；实挂本身原样保留，仅做核对。
 */

import { Cell, Grid, RowModel, RowOption, findOption, runSegments } from './model';

export interface RowPlan {
  rowIndex: number;
  hooks: number[];
  count: number;
}

export interface SolveResult {
  feasible: boolean;
  /** 建议方案：不可行为 null */
  plans: RowPlan[] | null;
  totalHooks: number;
  /** 不可行原因（可行时为 null） */
  reason: string | null;
  /** 首个无法满足相邻行异列约束的行号（0 起），用于界面提示 */
  blockedAtRow: number | null;
}

/** 两个挂点集合是否同列相撞（相邻行异列约束） */
export function conflicts(prevHooks: number[], hooks: number[]): boolean {
  let i = 0;
  let j = 0;
  while (i < prevHooks.length && j < hooks.length) {
    if (prevHooks[i] === hooks[j]) return true;
    if (prevHooks[i] < hooks[j]) i++;
    else j++;
  }
  return false;
}

interface DpNode {
  option: RowOption;
  total: number;
  prevIndex: number; // 上一行状态索引，-1 表示首行
}

/**
 * 对给定行模型序列做动态规划。
 * fixed[i] 非 null 时该行只能使用与该挂点集合一致的挂法（已登记实挂）。
 */
export function solve(models: RowModel[], fixed: (number[] | null)[]): SolveResult {
  if (models.length === 0) {
    return { feasible: true, plans: [], totalHooks: 0, reason: null, blockedAtRow: null };
  }

  // 每行：可选状态列表
  const layers: DpNode[][] = [];

  for (let r = 0; r < models.length; r++) {
    const model = models[r];
    let candidates: RowOption[];
    if (fixed[r]) {
      const matched = findOption(model, fixed[r]!);
      if (!matched) {
        // 实挂本身违规（越界、挂点非法或超限），交由核对模块报错；此处视为无解。
        return infeasible(r, `第 ${r + 1} 行实挂不满足浮线上限或含非法挂点，无法据此排后续行`);
      }
      candidates = [matched];
    } else {
      candidates = model.options;
    }

    const layer: DpNode[] = [];
    if (r === 0) {
      for (const option of candidates) {
        layer.push({ option, total: option.count, prevIndex: -1 });
      }
    } else {
      const prev = layers[r - 1];
      for (const option of candidates) {
        let best: DpNode | null = null;
        for (let p = 0; p < prev.length; p++) {
          const node = prev[p];
          if (conflicts(node.option.hooks, option.hooks)) continue;
          const total = node.total + option.count;
          if (!best || total < best.total) {
            best = { option, total, prevIndex: p };
          }
        }
        if (best) layer.push(best);
      }
      if (layer.length === 0) {
        return infeasible(
          r,
          `第 ${r} 行与第 ${r + 1} 行无法同时满足“相邻行不同列挂线”，请调整已登记实挂或浮线上限`,
        );
      }
    }
    if (layer.length === 0) {
      return infeasible(r, `第 ${r + 1} 行没有可行挂法`);
    }
    layers.push(layer);
  }

  // 回溯：取总数最小的末行状态（candidate 本身按 count/字典序排序，
  // 同总数时先加入者字典序更靠前）
  const last = layers[layers.length - 1];
  let bestIndex = 0;
  for (let i = 1; i < last.length; i++) {
    if (last[i].total < last[bestIndex].total) bestIndex = i;
  }

  const plans: RowPlan[] = [];
  let r = layers.length - 1;
  let idx = bestIndex;
  while (r >= 0) {
    const node = layers[r][idx];
    plans.unshift({ rowIndex: r, hooks: [...node.option.hooks], count: node.option.count });
    idx = node.prevIndex;
    r--;
  }

  return {
    feasible: true,
    plans,
    totalHooks: last[bestIndex].total,
    reason: null,
    blockedAtRow: null,
  };
}

function infeasible(row: number, reason: string): SolveResult {
  return { feasible: false, plans: null, totalHooks: 0, reason, blockedAtRow: row };
}

/** 核对单条实挂：挂点合法性、浮线是否超限 */
export interface ActualRowIssue {
  rowIndex: number;
  illegalHooks: number[];
  overLimitSpans: { color: Cell; from: number; to: number; span: number; limit: number }[];
}

export function checkActualRow(
  model: RowModel,
  actualHooks: number[],
  limit: number,
): ActualRowIssue {
  const legal = new Set(model.legalHooks);
  const illegalHooks = actualHooks.filter((c) => !legal.has(c));
  const validHooks = actualHooks.filter((c) => legal.has(c));
  const overLimitSpans: ActualRowIssue['overLimitSpans'] = [];

  for (const run of model.runs) {
    const first = run.positions[0];
    const last = run.positions[1];
    const hooksInRun = validHooks.filter((c) => c > first && c < last);
    for (const seg of runSegments(run, hooksInRun)) {
      if (seg.span > limit) {
        overLimitSpans.push({ color: run.color, ...seg, limit });
      }
    }
  }
  return { rowIndex: model.rowIndex, illegalHooks, overLimitSpans };
}

export interface CheckResult {
  issues: ActualRowIssue[];
  hasErrors: boolean;
  /** 相邻行同列挂线的位置 */
  adjacencyConflicts: { rowIndex: number; column: number }[];
}

/** 按实挂核对整图：只检查、不改动实挂数据 */
export function checkActual(
  grid: Grid,
  models: RowModel[],
  actual: (number[] | null)[],
  limit: number,
): CheckResult {
  const issues: ActualRowIssue[] = [];
  const adjacencyConflicts: CheckResult['adjacencyConflicts'] = [];

  actual.forEach((hooks, r) => {
    if (!hooks) return;
    const issue = checkActualRow(models[r], hooks, limit);
    if (issue.illegalHooks.length || issue.overLimitSpans.length) issues.push(issue);
  });

  for (let r = 0; r + 1 < grid.length; r++) {
    const a = actual[r];
    const b = actual[r + 1];
    if (!a || !b) continue;
    const set = new Set(a);
    for (const c of b) if (set.has(c)) adjacencyConflicts.push({ rowIndex: r + 1, column: c });
  }

  return {
    issues,
    adjacencyConflicts,
    hasErrors: issues.length > 0 || adjacencyConflicts.length > 0,
  };
}
