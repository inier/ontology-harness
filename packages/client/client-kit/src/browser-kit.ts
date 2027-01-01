import * as React from 'react';
import {
  Button,
  Checkbox,
  FailureNotice,
  Input,
  Modal,
  Pill,
  SegmentedTabs,
  StateDot,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { ComponentKit, ReactLike, VNode } from './types.js';

/**
 * 浏览器专用入口：把平台提供的 React 与官方 primitives 装配成渲染层注入项。
 * Node 侧入口 index.ts 不导出本文件，故进程内加载不会拉入浏览器依赖。
 */
export const browserComponentKit: ComponentKit = {
  Button,
  Input,
  Checkbox,
  Modal,
  FailureNotice,
  StateDot,
  Pill,
  SegmentedTabs,
  Tag,
};

export const browserReact = React as unknown as ReactLike;

/** 导航行图标：壳层只给 {size, wide}，图形由插件自绘，不引用平台内部图标资源。 */
export function createGlyphIcon(pathData: string): (props: { readonly size?: number }) => VNode {
  const h = browserReact.createElement;
  return function PanelGlyph({ size }: { readonly size?: number }): VNode {
    const edge = size ?? 16;
    return h('svg', {
      width: edge,
      height: edge,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: false,
    }, h('path', { d: pathData }));
  };
}