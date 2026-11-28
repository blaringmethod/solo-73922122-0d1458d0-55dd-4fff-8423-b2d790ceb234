// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { start } from '../src/app';
import { loadState } from '../src/state';

/**
 * 交付前手动走查（自动化版）：缩小 → 缩小期间更正 → 分次放大恢复，
 * 每一步对照存档与视图的实际数据，而不只是看界面文本。
 */
describe('交付走查：缩小、更正与恢复', () => {
  it('全流程对照实际数据', () => {
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    start();

    const setNumber = (action: string, value: number) => {
      const input = document.querySelector<HTMLInputElement>(`input[data-action="${action}"]`)!;
      input.value = String(value);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const rect = (row: number, col: number) =>
      document
        .querySelector<SVGRectElement>(`rect[data-row="${row}"][data-col="${col}"]`)!
        .dispatchEvent(new Event('click', { bubbles: true }));
    const hook = (row: number, col: number) =>
      document
        .querySelector<HTMLInputElement>(
          `input[data-action="hook"][data-row="${row}"][data-col="${col}"]`,
        )!
        .click();
    const register = (row: number) =>
      document
        .querySelector<HTMLButtonElement>(`[data-action="register"][data-row="${row}"]`)!
        .click();
    const snapshot = () => JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);

    // ---- 1. 造一张 3 行 × 6 针的图，上限 1，登记前两行 ----
    setNumber('rows', 3);
    setNumber('cols', 6);
    rect(0, 2); rect(0, 3); // 行0 AABBAA
    rect(1, 1);              // 行1 ABA
    setNumber('limit', 1);
    hook(0, 3); register(0); // 行0 实挂列 3
    hook(1, 1); register(1); // 行1 实挂列 1
    let s = snapshot();
    expect(s.store.actual.slice(0, 2)).toEqual([[3], [1]]);
    expect(s.store.grid[0].slice(0, 6)).toEqual([0, 0, 1, 1, 0, 0]);

    // ---- 2. 先缩到 1 行（列宽仍为 6）：行1 整行落到图外，登记下一行被暂停 ----
    setNumber('rows', 1);
    s = snapshot();
    expect(s.rows).toBe(1);
    expect(s.store.actual[1]).toEqual([1]); // 行1 数据完好
    expect(document.querySelectorAll('rect.cell').length).toBe(6);
    expect(document.body.textContent).toContain('先放大格图');

    // ---- 3. 缩小期间更正可见行：取消/重挂可见列，图外数据必须照留 ----
    // 行0 实挂列 3：先取消（可见、合法），再改挂列 2，图外行 1 始终不受影响
    hook(0, 3); // 取消列 3
    s = snapshot();
    expect(s.actual[0]).toEqual([]);
    expect(s.store.actual[0]).toEqual([]);
    hook(0, 2); // 改挂列 2
    s = snapshot();
    expect(s.actual[0]).toEqual([2]);
    expect(s.store.actual[0]).toEqual([2]);
    expect(s.store.actual[1]).toEqual([1]); // 图外行 1 的登记原样保留

    // ---- 4. 再改窄到 2 针：列 2 实挂随之落到图外，视图为空、存档保留，且不报错 ----
    setNumber('cols', 2);
    s = snapshot();
    expect(s.actual).toEqual([[]]);
    expect(s.store.actual[0]).toEqual([2]);
    expect(document.body.textContent).not.toContain('实挂核对发现问题');

    // ---- 5. 分多次放大：先放回列，再放行，每次只恢复新露出的部分 ----
    setNumber('cols', 3); // cols=3 时可见列 0..2，列 2 在本次放大中重新露出
    s = snapshot();
    expect(s.actual[0]).toEqual([2]); // 仅本次新露出的列 2 恢复
    setNumber('cols', 5); // 再放大没有新的隐藏实挂，数据不重复、不回滚
    s = snapshot();
    expect(s.actual[0]).toEqual([2]);
    setNumber('cols', 6);
    s = snapshot();
    expect(s.grid[0]).toEqual([0, 0, 1, 1, 0, 0]); // 格色按原行列恢复
    expect(s.actual[0]).toEqual([2]); // 缩小期间的更正（列2）保留，旧列3不复活

    setNumber('rows', 2); // 行1 接回
    s = snapshot();
    expect(s.actual[1]).toEqual([1]);
    expect(s.grid[1]).toEqual([0, 1, 0, 0, 0, 0]);
    setNumber('rows', 3);
    s = snapshot();
    expect(s.actual).toEqual([[2], [1], null]);
    expect(document.querySelectorAll('.banner-warn').length).toBe(0); // 提示消失
    expect(document.querySelectorAll('.hook-actual').length).toBe(2);

    // ---- 6. 刷新后仍可恢复：重新挂载，再缩小再放大 ----
    document.body.innerHTML = '<div id="app"></div>';
    start();
    const loaded = loadState();
    expect(loaded.rows).toBe(3);
    expect(loaded.store.actual.slice(0, 2)).toEqual([[2], [1]]);
    setNumber('rows', 1);
    setNumber('cols', 2);
    expect(document.querySelectorAll('rect.cell').length).toBe(2);
    setNumber('rows', 3);
    setNumber('cols', 6);
    expect(document.querySelectorAll('rect.cell').length).toBe(18);
    expect(document.querySelectorAll('.hook-actual').length).toBe(2);

    // ---- 7. 撤下全部实挂：图外登记一并清空 ----
    setNumber('cols', 2);
    setNumber('rows', 1);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    document.querySelector<HTMLButtonElement>('[data-action="reset-actual"]')!.click();
    expect(confirmSpy).toHaveBeenCalled();
    s = snapshot();
    expect(s.store.actual.every((h: unknown) => h === null)).toBe(true);
    expect(s.actual.every((h: unknown) => h === null)).toBe(true);
    // 格色保留在存档
    expect(s.store.grid[0].slice(0, 6)).toEqual([0, 0, 1, 1, 0, 0]);
    setNumber('rows', 3);
    setNumber('cols', 6);
    expect(document.querySelectorAll('.hook-actual').length).toBe(0);
    expect(document.querySelectorAll('rect.cell').length).toBe(18); // 格图仍在
  });

  it('已勾非法实挂可取消（窄化导致合法挂点变非法）', () => {
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    start();
    const setNumber = (action: string, value: number) => {
      const input = document.querySelector<HTMLInputElement>(`input[data-action="${action}"]`)!;
      input.value = String(value);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const rect = (row: number, col: number) =>
      document
        .querySelector<SVGRectElement>(`rect[data-row="${row}"][data-col="${col}"]`)!
        .dispatchEvent(new Event('click', { bubbles: true }));
    const hook = (row: number, col: number) =>
      document
        .querySelector<HTMLInputElement>(
          `input[data-action="hook"][data-row="${row}"][data-col="${col}"]`,
        )!
        .click();

    setNumber('rows', 1);
    setNumber('cols', 6);
    rect(0, 2); rect(0, 3);
    setNumber('limit', 0);
    hook(0, 2); hook(0, 3);
    document.querySelector<HTMLButtonElement>('[data-action="register"][data-row="0"]')!.click();

    // 窄化到 3 针：列 2 变成同色针（AAB），实挂非法
    setNumber('cols', 3);
    const illegal = document.querySelector<HTMLInputElement>(
      'input[data-action="hook"][data-row="0"][data-col="2"]',
    )!;
    expect(illegal.checked).toBe(true);
    expect(illegal.disabled).toBe(false);
    illegal.click(); // 取消非法实挂
    expect(illegal.checked).toBe(false);
    const s = JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);
    expect(s.actual[0]).toEqual([]);
    expect(s.store.actual[0]).toEqual([3]); // 图外列 3 不受影响
  });
});
