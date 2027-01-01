import type { PanelContext, ScreenView } from '@ontology-harness/client-kit';
import { KB_LIST_SCREEN } from '../screens/kb-list.js';

/** 面板上下文白名单：知识库域只跨屏传递知识库编码 */
export const KNOWLEDGE_CONTEXT_KEYS: readonly string[] = ['kbCode'];

/**
 * 只有 S05 的选中行贡献上下文：S09 检索测试必须先选知识库，
 * 由本通道把 S05 的选中行带过去（也支持 hash query 深链恢复）。
 * S06/S07 的所属知识库、S08/S10 的查询条件都有本屏输入控件，不走上下文强制；
 * 它们的选中键语义分别是数据源/文档/结果行，不是「当前知识库」。
 * S05 尚无选中行时返回 undefined，保留既有上下文。
 */
export function knowledgeContextOf(screenId: string, view: ScreenView): PanelContext | undefined {
  if (screenId !== KB_LIST_SCREEN.screenId) return undefined;
  const kbCode = view.selectedKey;
  return kbCode === undefined || kbCode === '' ? undefined : { kbCode };
}