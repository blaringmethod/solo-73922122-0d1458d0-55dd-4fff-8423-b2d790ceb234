// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { start } from '../src/app';

/** 在真实 DOM 上跑一遍关键操作：格图编辑、求解、逐行登记、实挂核对、无解撤建议 */
describe('网页端到端操作（jsdom）', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    start();
  });

  function $(selector: string): HTMLElement {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`缺少元素：${selector}`);
    return el;
  }

  function rect(row: number, col: number): SVGRectElement {
    const el = document.querySelector<SVGRectElement>(`rect[data-row="${row}"][data-col="${col}"]`);
    if (!el) throw new Error(`缺少方格 ${row},${col}`);
    return el;
  }

  function setNumber(action: string, value: number): void {
    const input = document.querySelector<HTMLInputElement>(`input[data-action="${action}"]`)!;
    input.value = String(value);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function clickButton(action: string, row?: number): void {
    const selector =
      row === undefined
        ? `[data-action="${action}"]`
        : `[data-action="${action}"][data-row="${row}"]`;
    $(selector).click();
  }

  function hookCheckbox(row: number, col: number): HTMLInputElement {
    return document.querySelector<HTMLInputElement>(
      `input[data-action="hook"][data-row="${row}"][data-col="${col}"]`,
    )!;
  }

  it('初始渲染：8 行限制、默认 4x6 格图、建议横幅存在', () => {
    expect($('h1').textContent).toContain('双色平织挂线图');
    expect(document.querySelectorAll('rect.cell').length).toBe(24);
    expect($('.banner-ok').textContent).toContain('挂点');
  });

  it('点击方格切换颜色并触发重新求解；改尺寸后格图数量变化', () => {
    const before = rect(0, 0).getAttribute('class');
    rect(0, 0).dispatchEvent(new Event('click', { bubbles: true }));
    const after = rect(0, 1).getAttribute('class');
    void after;
    expect(rect(0, 0).getAttribute('class')).not.toBe(before);

    setNumber('rows', 2);
    setNumber('cols', 4);
    expect(document.querySelectorAll('rect.cell').length).toBe(8);
  });

  it('录入 ABA 两行、上限 0：提示无解并撤下建议，实挂区仍可操作', () => {
    setNumber('rows', 2);
    setNumber('cols', 3);
    // 点出 ABA / ABA（默认全 A，点中间列）
    rect(0, 1).dispatchEvent(new Event('click', { bubbles: true }));
    rect(1, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 0);
    expect($('.banner-error').textContent).toContain('无解');
    expect(document.querySelectorAll('.hook-suggest').length).toBe(0);
    // 第一行的挂点勾选仍可用（实挂照录流程不被无解阻断）
    expect(hookCheckbox(0, 1).disabled).toBe(false);
  });

  it('逐行登记：与建议不同也照录，登记后下一行解锁，核对标记同列冲突', () => {
    setNumber('rows', 2);
    setNumber('cols', 3);
    rect(0, 1).dispatchEvent(new Event('click', { bubbles: true }));
    rect(1, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 1);

    // 第一行勾选列 1（建议是 0 挂，属于“与建议不同”）并登记
    hookCheckbox(0, 1).click();
    expect($('.diff-tag').textContent).toContain('与建议不同');
    clickButton('register', 0);

    // 第一行变为实挂实心圆，第二行解锁
    expect(document.querySelectorAll('.hook-actual').length).toBe(1);
    expect(hookCheckbox(1, 1).disabled).toBe(false);

    // 第二行也挂列 1 并登记 -> 相邻行同列冲突警告
    hookCheckbox(1, 1).click();
    clickButton('register', 1);
    expect($('.banner-warn').textContent).toContain('同列挂线');
    expect(document.querySelectorAll('.hook-bad').length).toBeGreaterThan(0);
  });

  it('更正已登记实挂后核对即时刷新；撤下实挂恢复全图建议', () => {
    setNumber('rows', 2);
    setNumber('cols', 3);
    rect(0, 1).dispatchEvent(new Event('click', { bubbles: true }));
    rect(1, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 1);
    hookCheckbox(0, 1).click();
    clickButton('register', 0);
    hookCheckbox(1, 1).click();
    clickButton('register', 1);
    expect(document.querySelectorAll('.banner-warn').length).toBe(1);

    // 取消第二行列 1 的实挂 -> 冲突消失
    hookCheckbox(1, 1).click();
    expect(document.querySelectorAll('.banner-warn').length).toBe(0);

    // 撤下全部实挂（绕过 confirm）
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    clickButton('reset-actual');
    expect(confirmSpy).toHaveBeenCalled();
    expect(document.querySelectorAll('.hook-actual').length).toBe(0);
    expect($('.banner-ok')).toBeTruthy();
  });

  it('状态写入 localStorage，重新挂载后恢复', async () => {
    setNumber('rows', 2);
    setNumber('cols', 3);
    rect(0, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 2);
    const saved = JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);
    expect(saved.limit).toBe(2);
    expect(saved.grid[0][1]).toBe(1);

    // 重新挂载：清空 app 再 start，应从 localStorage 恢复
    document.body.innerHTML = '<div id="app"></div>';
    start();
    const limitInput = document.querySelector<HTMLInputElement>('input[data-action="limit"]')!;
    expect(Number(limitInput.value)).toBe(2);
    expect(document.querySelectorAll('rect.cell').length).toBe(6);
  });

  it('缩小格图后图外实挂隐藏且不报错，登记暂停并提示先放大，放大后恢复', () => {
    // 8 行 × 6 针（满行数）：行 0 图案 AABBAA（缺口列 2、3），行 1 图案 ABA（缺口列 1）
    setNumber('rows', 8);
    setNumber('cols', 6);
    rect(0, 2).dispatchEvent(new Event('click', { bubbles: true }));
    rect(0, 3).dispatchEvent(new Event('click', { bubbles: true }));
    rect(1, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 1);
    // 行 0 登记列 3，行 1 登记列 1（不同列，不产生相邻行冲突）
    hookCheckbox(0, 3).click();
    clickButton('register', 0);
    hookCheckbox(1, 1).click();
    clickButton('register', 1);
    expect(document.querySelectorAll('.banner-warn').length).toBe(0);

    // 改窄到 3 针：行 0 的列 3 实挂落到图外
    setNumber('cols', 3);
    expect(document.querySelectorAll('rect.cell').length).toBe(24);
    // 图外实挂不参与核对：没有核对警告（图外提示横幅不含“核对”字样）
    expect(document.querySelectorAll('.banner-warn').length).toBe(1);
    expect(document.querySelector('.banner-warn')!.textContent).toContain('格图之外还藏着登记数据');
    expect($('.hint-block, .banner-warn').textContent).toContain('放大');

    // 再缩到 3 行：行 1 整行落到图外，窗口内第 3 行（原行 2）成为“下一行待织”但登记被暂停
    setNumber('rows', 3);
    expect(document.querySelectorAll('rect.cell').length).toBe(9);
    const registerBtn = document.querySelector<HTMLButtonElement>(
      'button[data-action="register"]',
    )!;
    expect(registerBtn.disabled).toBe(true);
    expect(document.body.textContent).toContain('已暂停登记下一行');

    // 放大回去：图外行与图外列逐次恢复，图外提示与核对警告都消失
    setNumber('rows', 8);
    setNumber('cols', 6);
    expect(document.querySelectorAll('rect.cell').length).toBe(48);
    expect(document.querySelectorAll('.hook-actual').length).toBe(2); // 行0、行1 各一挂
    expect(document.querySelectorAll('.banner-warn').length).toBe(0);
  });

  it('已勾选的实挂即使变成非法也能在可见区取消，撤下实挂会清掉图外登记', () => {
    // 单行 AABBAA、上限 0：缺口列 2、3 都必须挂
    setNumber('rows', 1);
    setNumber('cols', 6);
    rect(0, 2).dispatchEvent(new Event('click', { bubbles: true }));
    rect(0, 3).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 0);
    hookCheckbox(0, 2).click();
    hookCheckbox(0, 3).click();
    clickButton('register', 0);

    // 改窄到 3 针（AAB）：列 2 在新格图上不再是异色针缺口，实挂变非法
    setNumber('cols', 3);
    const illegal = hookCheckbox(0, 2);
    expect(illegal.checked).toBe(true);
    expect(illegal.disabled).toBe(false); // 已勾的非法实挂允许取消
    illegal.click();
    expect(hookCheckbox(0, 2).checked).toBe(false);

    // 图外还有列 3 的实挂，撤下全部实挂后图外登记也清空
    const savedBefore = JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);
    expect(savedBefore.store.actual[0]).toContain(3);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    clickButton('reset-actual');
    const savedAfter = JSON.parse(localStorage.getItem('two-color-weave-planner:v1')!);
    expect(savedAfter.store.actual.every((h: unknown) => h === null)).toBe(true);
    // 再放大也没有残留实挂圆点
    setNumber('cols', 6);
    expect(document.querySelectorAll('.hook-actual').length).toBe(0);
  });

  it('刷新（重新挂载）后缩小期间藏起的数据仍可放大恢复', () => {
    setNumber('rows', 2);
    setNumber('cols', 5);
    rect(0, 1).dispatchEvent(new Event('click', { bubbles: true }));
    rect(1, 1).dispatchEvent(new Event('click', { bubbles: true }));
    setNumber('limit', 1);
    hookCheckbox(0, 1).click();
    clickButton('register', 0);
    hookCheckbox(1, 1).click();
    clickButton('register', 1);
    setNumber('cols', 3);
    setNumber('rows', 1);

    // 重新挂载模拟刷新
    document.body.innerHTML = '<div id="app"></div>';
    start();
    expect(document.querySelectorAll('rect.cell').length).toBe(3); // 仍是 1×3 窗口
    expect(document.body.textContent).toContain('放大');

    setNumber('rows', 2);
    setNumber('cols', 5);
    expect(document.querySelectorAll('rect.cell').length).toBe(10);
    expect(document.querySelectorAll('.hook-actual').length).toBe(2);
  });
});
