import type { PanelContext, ScreenView } from '@ontology-harness/client-kit';
import { ONTOLOGY_MODEL_LIST_SCREEN } from '../screens/ontology-model-list.js';

/** 面板上下文白名单：本体域只跨屏传递模型编码，其余键一律丢弃 */
export const ONTOLOGY_CONTEXT_KEYS: readonly string[] = ['modelCode'];

/**
 * 只有 S01 的选中行贡献上下文：S02 的六个行动点都要求 modelCode，
 * 而 S02 自身没有模型选择控件，靠本通道从 S01 带入（CR-01）。
 * S03/S04 不贡献——它们的选中键是 releaseCode / 查询结果行，语义不是「当前维护的模型」。
 * S01 尚无选中行时返回 undefined（保留既有上下文）：控制器没有卸载模型的入口，
 * 清空上下文只会让 S02 显示引导态却仍持有上一个模型的草稿，两者不一致。
 */
export function ontologyContextOf(screenId: string, view: ScreenView): PanelContext | undefined {
  if (screenId !== ONTOLOGY_MODEL_LIST_SCREEN.screenId) return undefined;
  const modelCode = view.selectedKey;
  return modelCode === undefined || modelCode === '' ? undefined : { modelCode };
}