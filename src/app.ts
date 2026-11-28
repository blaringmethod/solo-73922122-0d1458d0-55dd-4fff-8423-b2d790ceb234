import { COLORS, ChartIssue, ChartRow, renderChart } from './chart';
import { MAX_COLS, MAX_ROWS } from './model';
import {
  AppState,
  clearActual,
  defaultState,
  derive,
  hasHiddenRegistration,
  hiddenSummary,
  loadState,
  registerRow,
  registeredCount,
  resizeGrid,
  saveState,
  setLimit,
  syncVisibleDraft,
  toggleCell,
  toggleDraft,
  updateActual,
} from './state';

export function start(): void {
  const root = document.querySelector<HTMLDivElement>('#app');
  if (!root) throw new Error('缺少 #app 挂载点');
  const app: HTMLDivElement = root;

  // 每次挂载都从持久化数据新建一份状态，实例之间互不影响
  const state: AppState = ((): AppState => {
    try {
      return loadState();
    } catch {
      return defaultState();
    }
  })();

  function issueForRow(derived: ReturnType<typeof derive>, rowIndex: number): ChartIssue {
    const illegalColumns: number[] = [];
    const overLimitColumns: number[] = [];
    const adjacencyColumns: number[] = [];

    const issue = derived.check.issues.find((i) => i.rowIndex === rowIndex);
    if (issue) {
      illegalColumns.push(...issue.illegalHooks);
      for (const span of issue.overLimitSpans) {
        for (let c = span.from + 1; c < span.to; c++) overLimitColumns.push(c);
      }
    }
    for (const conflict of derived.check.adjacencyConflicts) {
      if (conflict.rowIndex === rowIndex || conflict.rowIndex === rowIndex + 1) {
        adjacencyColumns.push(conflict.column);
      }
    }
    return {
      illegalColumns: [...new Set(illegalColumns)],
      overLimitColumns: [...new Set(overLimitColumns)],
      adjacencyColumns: [...new Set(adjacencyColumns)],
    };
  }

  function buildChartRows(derived: ReturnType<typeof derive>): ChartRow[] {
    const registered = registeredCount(state);
    return state.grid.map((cells, r) => {
      const plan = derived.solve.plans ? derived.solve.plans[r] : null;
      const isRegistered = r < registered;
      return {
        cells,
        model: derived.models[r],
        plan,
        registered: isRegistered,
        hooks: {
          suggested: plan ? plan.hooks : [],
          actual: state.actual[r],
        },
        issue: issueForRow(derived, r),
      };
    });
  }

  function renderHiddenNotice(): string {
    const summary = hiddenSummary(state);
    const parts: string[] = [];
    if (summary.hiddenRows > 0 || summary.hiddenHooks > 0) {
      const detail: string[] = [];
      if (summary.hiddenRows > 0) detail.push(`${summary.hiddenRows} 行已登记实挂整行在图外`);
      if (summary.hiddenHooks > 0) detail.push(`${summary.hiddenHooks} 个实挂点落在图外列`);
      parts.push(
        `<div class="banner banner-warn"><strong>格图之外还藏着登记数据：</strong>${detail.join(
          '，',
        )}。这些数据已暂时隐藏，不显示也不参与核对与排建议；请先放大格图（调大行数/每行数针）把它们接回来，再继续登记下一行。</div>`,
      );
    } else if (summary.hiddenCells) {
      parts.push(
        `<p class="hint hint-hidden">图外还留有已录入的格色，当前不显示也不参与核对与排建议；放大格图后会按原行列恢复。</p>`,
      );
    }
    return parts.join('');
  }

  function renderStatus(derived: ReturnType<typeof derive>, registered: number): string {
    const parts: string[] = [];
    if (derived.solve.feasible) {
      parts.push(
        `<div class="banner banner-ok">建议方案共需 <strong>${derived.solve.totalHooks}</strong> 个挂点` +
          (registered > 0 ? `（已登记 ${registered} 行，建议只覆盖未织行）` : '') +
          '。</div>',
      );
    } else {
      parts.push(
        `<div class="banner banner-error"><strong>当前条件无解，已撤下建议。</strong>${derived.solve.reason ?? ''}` +
          ' 已登记的实挂保留，可在下方核对问题后更正，或调整格图/浮线上限。</div>',
      );
    }
    if (derived.check.hasErrors) {
      const lines: string[] = [];
      for (const issue of derived.check.issues) {
        if (issue.illegalHooks.length) {
          lines.push(
            `第 ${issue.rowIndex + 1} 行非法挂点列 ${issue.illegalHooks.map((c) => c + 1).join('、')}`,
          );
        }
        for (const span of issue.overLimitSpans) {
          lines.push(
            `第 ${issue.rowIndex + 1} 行 ${COLORS[span.color].name}线第 ${span.from + 1}→${span.to + 1} 针浮线跨 ${span.span} 针，超过上限 ${span.limit}`,
          );
        }
      }
      for (const conflict of derived.check.adjacencyConflicts) {
        lines.push(
          `第 ${conflict.rowIndex} 行与第 ${conflict.rowIndex + 1} 行在第 ${conflict.column + 1} 列同列挂线`,
        );
      }
      parts.push(
        `<div class="banner banner-warn"><strong>实挂核对发现问题：</strong><ul>${lines
          .map((l) => `<li>${l}</li>`)
          .join('')}</ul></div>`,
      );
    }
    return parts.join('');
  }

  function renderRowPanels(derived: ReturnType<typeof derive>, registered: number): string {
    return state.grid
      .map((_, r) => {
        const isRegistered = r < registered;
        const isNext = r === registered;
        const model = derived.models[r];
        const plan = derived.solve.plans ? derived.solve.plans[r] : null;
        const draft = state.drafts[r];
        const actual = state.actual[r];
        const shown = isRegistered ? actual ?? [] : draft;

        const checkboxes = Array.from({ length: state.cols }, (_, c) => {
          const legal = model.legalHooks.includes(c);
          const checked = shown.includes(c);
          const disabled = !isRegistered && !isNext;
          // 已登记行的非法列：已勾选的实挂即使非法也允许取消，未勾选的非法列仍不可新挂
          const controlDisabled =
            disabled || (!legal && !(isRegistered && checked));
          return `<label class="hook-check${legal ? '' : ' hook-check-illegal'}" title="${
            legal ? '合法挂点' : '该列不是异色针缺口，不能挂'
          }">
            <input type="checkbox" data-action="hook" data-row="${r}" data-col="${c}"
              ${checked ? 'checked' : ''} ${controlDisabled ? 'disabled' : ''}/>
            <span>${c + 1}</span>
          </label>`;
        }).join('');

        let actionHtml = '';
        if (isRegistered) {
          actionHtml = `
            <p class="row-state">已织 · 实挂 ${actual!.length} 针
              ${plan ? `（建议 ${plan.count} 针）` : ''}
              <span class="hint-inline">勾选/取消即更正该行实挂，下方核对随之刷新</span></p>`;
        } else if (isNext) {
          const blocked = hasHiddenRegistration(state);
          const suggestText = plan
            ? `建议挂点：${plan.hooks.length ? plan.hooks.map((c) => c + 1).join('、') + ' 列' : '本行为 0 挂'}`
            : '无可用建议';
          const diff =
            plan && !sameSet(plan.hooks, draft)
              ? '<span class="diff-tag">与建议不同，照录</span>'
              : '';
          actionHtml = blocked
            ? `
            <p class="row-state row-state-next">下一行待织 · ${suggestText} ${diff}</p>
            <p class="hint-inline hint-block">图外还有已登记行或实挂点，已暂停登记下一行；请先放大格图接回图外数据。</p>
            <button class="btn btn-primary btn-small" disabled data-action="register" data-row="${r}">登记本行实挂</button>`
            : `
            <p class="row-state row-state-next">下一行待织 · ${suggestText} ${diff}</p>
            <button class="btn btn-primary btn-small" data-action="register" data-row="${r}">登记本行实挂</button>`;
        } else {
          actionHtml = `<p class="row-state row-muted">等待前面行登记</p>`;
        }

        return `<div class="row-panel ${isRegistered ? 'registered' : ''} ${isNext ? 'next' : ''}">
          <h3>第 ${r + 1} 行 ${isRegistered ? '✅' : isNext ? '🧶' : ''}</h3>
          <div class="hook-checks">${checkboxes}</div>
          ${actionHtml}
        </div>`;
      })
      .join('');
  }

  function sameSet(a: number[], b: number[]): boolean {
    return a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
  }

  function render(): void {
    saveState(state);
    const derived = derive(state);
    const registered = registeredCount(state);

    app.innerHTML = `
      <header class="app-header">
        <h1>双色平织挂线图</h1>
        <p class="subtitle">录入等宽双色格图（至多 ${MAX_ROWS} 行、每行至多 ${MAX_COLS} 针），求解挂线最少的方案，并逐行登记实挂。</p>
      </header>

      <section class="controls card">
        <label>行数
          <input type="number" min="1" max="${MAX_ROWS}" value="${state.rows}" data-action="rows"/>
        </label>
        <label>每行数针
          <input type="number" min="1" max="${MAX_COLS}" value="${state.cols}" data-action="cols"/>
        </label>
        <label>浮线最多跨几针（未挂针数）
          <input type="number" min="0" max="${MAX_COLS - 1}" value="${state.limit}" data-action="limit"/>
        </label>
        <div class="legend">
          <span class="legend-item"><i class="swatch swatch-0"></i>${COLORS[0].name}（A 线）</span>
          <span class="legend-item"><i class="swatch swatch-1"></i>${COLORS[1].name}（B 线）</span>
          <span class="legend-item"><i class="dot dot-suggest"></i>建议挂点</span>
          <span class="legend-item"><i class="dot dot-actual"></i>实挂</span>
        </div>
        <button class="btn btn-warn" data-action="reset-actual">撤下全部实挂</button>
        <button class="btn" data-action="reset-all">清空格图</button>
      </section>

      ${renderStatus(derived, registered)}
      ${renderHiddenNotice()}

      <section class="card">
        <h2>格图与挂线方案</h2>
        <p class="hint">点击方格切换 A/B 色。弧线为该色线的浮线；空心圆是建议挂点，实心圆是已登记实挂，红框为核对问题。</p>
        <div class="chart-wrap">${renderChart(buildChartRows(derived))}</div>
      </section>

      <section class="card">
        <h2>逐行登记</h2>
        ${renderRowPanels(derived, registered)}
      </section>
    `;
  }

  function handleClick(event: Event): void {
    const targetEl = event.target as HTMLElement;

    // 格图方块：切换 A/B 色
    const rect = targetEl.closest<SVGRectElement>('rect.cell');
    if (rect) {
      toggleCell(state, Number(rect.dataset.row), Number(rect.dataset.col));
      render();
      return;
    }

    const target = targetEl.closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action!;

    if (action === 'reset-actual') {
      if (window.confirm('撤下全部已登记实挂？格图与浮线上限会保留。')) {
        clearActual(state);
        render();
      }
      return;
    }
    if (action === 'reset-all') {
      if (window.confirm('清空格图与全部实挂，恢复初始空白？')) {
        Object.assign(state, defaultState());
        render();
      }
      return;
    }
    if (action === 'register') {
      const r = Number(target.dataset.row);
      if (registerRow(state, r)) render();
      return;
    }
    if (action === 'hook') {
      const input = target as HTMLInputElement;
      const r = Number(input.dataset.row);
      const c = Number(input.dataset.col);
      const registered = registeredCount(state);
      if (r < registered) {
        // 已登记行：直接在实挂副本上更正，草稿保持同步
        const next = [...(state.actual[r] ?? [])];
        const at = next.indexOf(c);
        if (at >= 0) next.splice(at, 1);
        else next.push(c);
        next.sort((a, b) => a - b);
        updateActual(state, r, next);
        syncVisibleDraft(state, r, next);
      } else if (r === registered) {
        toggleDraft(state, r, c);
      }
      render();
      return;
    }
  }

  function handleChange(event: Event): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const input = target as HTMLInputElement;
    const value = Number(input.value);

    if (input.dataset.action === 'rows' || input.dataset.action === 'cols') {
      const rows = input.dataset.action === 'rows' ? clamp(value, 1, MAX_ROWS) : state.rows;
      const cols = input.dataset.action === 'cols' ? clamp(value, 1, MAX_COLS) : state.cols;
      resizeGrid(state, rows, cols);
      render();
    } else if (input.dataset.action === 'limit') {
      setLimit(state, clamp(value, 0, MAX_COLS - 1));
      render();
    }
  }

  function clamp(v: number, min: number, max: number): number {
    if (Number.isNaN(v)) return min;
    return Math.max(min, Math.min(max, v));
  }

  // 监听挂在容器上：重新挂载时旧容器及其监听一并失效
  app.addEventListener('click', handleClick);
  app.addEventListener('change', handleChange);
  render();
}
