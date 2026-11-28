// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { start } from '../src/app';
import { loadState } from '../src/state';

describe('旧版本状态迁移（无 store 字段的 v1 存档）', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('旧存档载入后自动补建全尺寸存档，缩小再放大可恢复', () => {
    // 手工构造旧格式：只有视图字段，没有 store
    const legacy = {
      rows: 2,
      cols: 3,
      limit: 1,
      grid: [
        [0, 1, 0],
        [0, 1, 0],
      ],
      actual: [[1], [1]],
      drafts: [[], []],
    };
    localStorage.setItem('two-color-weave-planner:v1', JSON.stringify(legacy));

    const state = loadState();
    expect(state.store.grid[0][1]).toBe(1);
    expect(state.store.actual[0]).toEqual([1]);
    expect(state.store.actual[1]).toEqual([1]);
    expect(state.actual).toEqual([[1], [1]]);

    // 经完整应用渲染一次并缩小/放大，数据仍可恢复
    document.body.innerHTML = '<div id="app"></div>';
    start();
    const setRows = (value: number) => {
      const el = document.querySelector<HTMLInputElement>('input[data-action="rows"]')!;
      el.value = String(value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setRows(1);
    expect(document.querySelectorAll('rect.cell').length).toBe(3);
    setRows(2);
    expect(document.querySelectorAll('rect.cell').length).toBe(6);
    // 两行实挂都按原列恢复（行 1 从图外接回）
    const restored = JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);
    expect(restored.actual).toEqual([[1], [1]]);
    expect(document.querySelectorAll('.hook-actual').length).toBe(2);
  });

  it('旧存档里越界（超出当前列宽）的实挂在迁移时被收进存档而非报错', () => {
    const legacy = {
      rows: 1,
      cols: 3,
      limit: 0,
      grid: [[0, 1, 0]],
      actual: [[1, 5]], // 列 5 超出 cols=3
      drafts: [[]],
    };
    localStorage.setItem('two-color-weave-planner:v1', JSON.stringify(legacy));
    const state = loadState();
    expect(state.actual[0]).toEqual([1]);      // 视图只留可见列
    expect(state.store.actual[0]).toEqual([1, 5]); // 越界挂点保存在存档
  });
});
