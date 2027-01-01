import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createPanelPage, createPanelStore, type ComponentKit, type ReactLike } from '../src/index.js';
import { createFakeClientRuntime } from '../src/testing.js';
import { createFixturePanel } from './fixture.js';

/**
 * 用真实 React 19 + react-dom/server 渲染同一套规格驱动逻辑，证明渲染层不依赖
 * 记录式假 h 也能产出真实 DOM；官方 primitives 在 Node 不可用，故此处用等价 DOM 组件表，
 * 官方组件的 props 映射由 browser-kit 与真机验收分别核对。
 */
const domKit: ComponentKit = {
  Button: 'button',
  Input: 'input',
  Checkbox: function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
    return React.createElement('label', null,
      React.createElement('input', { type: 'checkbox', checked, onChange: (event: React.ChangeEvent<HTMLInputElement>) => { onChange(event.target.checked); } }),
      label);
  },
  Modal: function Modal({ title, children, footer }: { title: string; children?: React.ReactNode; footer?: React.ReactNode }) {
    return React.createElement('div', { role: 'dialog', 'aria-label': title },
      React.createElement('h2', null, title), children, React.createElement('footer', null, footer));
  },
  FailureNotice: function FailureNotice({ message, retryLabel, onRetry, role }: { message: string; retryLabel?: string; onRetry?: () => void; role?: string }) {
    return React.createElement('div', { role: role ?? 'status' }, message,
      retryLabel === undefined ? null : React.createElement('button', { type: 'button', onClick: onRetry }, retryLabel));
  },
  StateDot: function StateDot({ state }: { state: string }) {
    return React.createElement('span', { 'data-state': state });
  },
  Pill: 'span',
};

const reactLike = React as unknown as ReactLike;

describe('真实 React 渲染', () => {
  it('整页组件产出真实导航、表格与选中态 HTML', () => {
    const panel = createFixturePanel();
    const runtime = createFakeClientRuntime({ 'ontology/listModels': true });
    runtime.ctx.locale.register(panel.localeNamespace, panel.dictionaries);
    const store = createPanelStore(panel);
    const page = createPanelPage({ react: reactLike, kit: domKit, contribution: {}, panel, ctx: runtime.ctx, store });
    const html = renderToStaticMarkup(React.createElement(page));
    expect(html).toContain('data-panel-id="fixture"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('列表维护');
    expect(html).toContain('<table');
    expect(html).toContain('名称');
    expect(html).toContain('data-screen-type="LIST_MAINTENANCE"');
    expect(html).toContain('共 1 条');
  });

  it('二级屏切换后渲染主从表与表格内编辑控件', () => {
    const panel = createFixturePanel();
    const runtime = createFakeClientRuntime();
    runtime.ctx.locale.register(panel.localeNamespace, panel.dictionaries);
    const store = createPanelStore(panel);
    const adapter = panel.adapters[1];
    if (adapter !== undefined) {
      const fake = adapter as unknown as { rows: Readonly<Record<string, unknown>>[] };
      fake.rows = [{ key: 'k1', flag: 'true', num: '3', text: '说明', kind: '对象类型' }];
    }
    store.select('frmFixtureMaster');
    const page = createPanelPage({ react: reactLike, kit: domKit, contribution: {}, panel, ctx: runtime.ctx, store });
    const html = renderToStaticMarkup(React.createElement(page));
    expect(html).toContain('data-screen-type="MASTER_DETAIL_FORM"');
    expect(html).toContain('data-region="detailGrid"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('删除行');
    expect(html).toContain('k1');
  });

  it('错误态渲染真实 alert 与重试按钮', () => {
    const panel = createFixturePanel();
    const runtime = createFakeClientRuntime();
    runtime.ctx.locale.register(panel.localeNamespace, panel.dictionaries);
    const store = createPanelStore(panel);
    store.fail('网关不可用');
    const page = createPanelPage({ react: reactLike, kit: domKit, contribution: {}, panel, ctx: runtime.ctx, store });
    const html = renderToStaticMarkup(React.createElement(page));
    expect(html).toContain('role="alert"');
    expect(html).toContain('网关不可用');
    expect(html).toContain('重试');
  });
});