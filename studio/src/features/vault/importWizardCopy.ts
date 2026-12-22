import { useMemo } from 'react'
import type { ImportSource } from '../../api/endpoints/import'
import { useI18nStore, type StudioLocale } from '../../i18n'

const en = {
  trigger: 'Migrate & Import',
  title: 'Import & Migration Wizard',
  subtitle: 'Bring Eagle libraries, Obsidian vaults, bookmarks, or local folders into Weft with dry-run preview.',
  sourceLabel: 'Source',
  'source.eagle': 'Eagle .library',
  'source.eagleDesc': 'Images, tags, ratings & folders',
  'source.eaglePlaceholder': '~/Pictures/Design.library',
  'source.obsidian': 'Obsidian Vault',
  'source.obsidianDesc': 'Markdown notes, tags & attachments',
  'source.obsidianPlaceholder': '~/Documents/MyVault',
  'source.bookmarks': 'Browser Bookmarks HTML',
  'source.bookmarksDesc': 'Chrome / Arc / Raindrop HTML export',
  'source.bookmarksPlaceholder': '~/Downloads/bookmarks.html',
  'source.dir': 'Local Folder',
  'source.dirDesc': 'Recursive scan of media & notes',
  'source.dirPlaceholder': '~/Pictures/References',
  pathLabel: 'Local Path',
  pathHint: 'Absolute path or ~/... path on this machine. Protected system paths are blocked automatically.',
  folderLabel: 'Target Folder (Optional)',
  folderRootOption: 'All Assets (No specific folder)',
  previewBtn: 'Preview Analysis (Dry-Run)',
  previewingBtn: 'Analyzing…',
  confirmBtn: 'Confirm Import',
  importingBtn: 'Importing…',
  cancelBtn: 'Cancel',
  doneBtn: 'Done',
  jumpToFolderBtn: 'Open Target Folder',
  previewTitle: 'Dry-Run Preview',
  previewNoWrite: 'Read-only · no vault changes yet',
  resultTitle: 'Import Complete',
  resultToastTitle: 'Import completed',
  resultToastDesc: 'Imported {imported} · Deduplicated {deduplicated} · Skipped {skipped}',
  resultAssignedNote: 'Linked {count} items to "{folder}"',
  'stat.new': 'To Import',
  'stat.imported': 'Imported',
  'stat.deduped': 'Duplicates',
  'stat.folders': 'Folders',
  'stat.tags': 'Tags',
  skippedMeta: '{count} skipped',
  sampleTitlesLabel: 'Sample Items ({shown} / {total})',
  sampleEmpty: 'No supported assets matched this path.',
  duplicateBadge: 'Duplicate',
  sampleTagsLabel: 'Detected Tags',
  errorsCount: '{count} items reported errors during import.',
  errorFallback: 'Import request failed',
  pathRequiredError: 'Enter a local file or folder path first.',
} as const

export type ImportWizardKey = keyof typeof en

const zhCN: Record<ImportWizardKey, string> = {
  trigger: '迁移导入',
  title: '迁移与批量导入向导',
  subtitle: '支持 Eagle 素材库、Obsidian 笔记库、浏览器书签 HTML 或本地目录，先 Dry-Run 预览再安全导入。',
  sourceLabel: '导入来源',
  'source.eagle': 'Eagle .library',
  'source.eagleDesc': '保留标签、评分、注释与目录',
  'source.eaglePlaceholder': '~/Pictures/Design.library',
  'source.obsidian': 'Obsidian Vault',
  'source.obsidianDesc': '导入 Markdown 笔记、标签与附件',
  'source.obsidianPlaceholder': '~/Documents/MyVault',
  'source.bookmarks': '浏览器书签 HTML',
  'source.bookmarksDesc': '解析 Chrome / Arc / Raindrop 导出文件',
  'source.bookmarksPlaceholder': '~/Downloads/bookmarks.html',
  'source.dir': '本地文件夹',
  'source.dirDesc': '递归扫描图片、音视频、文档与代码',
  'source.dirPlaceholder': '~/Pictures/References',
  pathLabel: '本地路径',
  pathHint: '填写本机路径（支持 ~/ 开头）；敏感目录与系统路径会被自动拦截。',
  folderLabel: '目标文件夹（可选）',
  folderRootOption: '不指定文件夹（放入全部素材）',
  previewBtn: '预览分析 (Dry-Run)',
  previewingBtn: '正在分析…',
  confirmBtn: '确认导入',
  importingBtn: '正在导入…',
  cancelBtn: '取消',
  doneBtn: '完成',
  jumpToFolderBtn: '前往目标文件夹',
  previewTitle: '预演分析结果',
  previewNoWrite: '仅只读扫描 · 尚未写入素材库',
  resultTitle: '导入已完成',
  resultToastTitle: '迁移导入完成',
  resultToastDesc: '新增 {imported} 项 · 去重 {deduplicated} 项 · 忽略 {skipped} 项',
  resultAssignedNote: '已归入文件夹「{folder}」（{count} 项）',
  'stat.new': '预计新增',
  'stat.imported': '已导入',
  'stat.deduped': '重复去重',
  'stat.folders': '识别目录',
  'stat.tags': '识别标签',
  skippedMeta: '已跳过 {count} 项',
  sampleTitlesLabel: '样本预览（{shown} / {total}）',
  sampleEmpty: '该路径下暂未匹配到可导入的素材文件。',
  duplicateBadge: '已存在',
  sampleTagsLabel: '识别到的标签',
  errorsCount: '有 {count} 项在导入过程中出现错误。',
  errorFallback: '迁移导入失败',
  pathRequiredError: '请先输入本地文件或文件夹路径。',
}

const COPY = { 'zh-CN': zhCN, en } as const

export function translateImportWizard(
  locale: StudioLocale,
  key: ImportWizardKey,
  params?: Record<string, string | number>,
): string {
  const raw: string = COPY[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] === undefined ? match : String(params[name]),
  )
}

export function useImportWizardT() {
  const locale = useI18nStore((s) => s.locale)
  return useMemo(
    () => (key: ImportWizardKey, params?: Record<string, string | number>) =>
      translateImportWizard(locale, key, params),
    [locale],
  )
}

export const IMPORT_SOURCE_META: readonly {
  id: ImportSource
  labelKey: ImportWizardKey
  descKey: ImportWizardKey
  placeholderKey: ImportWizardKey
}[] = [
  { id: 'eagle', labelKey: 'source.eagle', descKey: 'source.eagleDesc', placeholderKey: 'source.eaglePlaceholder' },
  { id: 'obsidian', labelKey: 'source.obsidian', descKey: 'source.obsidianDesc', placeholderKey: 'source.obsidianPlaceholder' },
  { id: 'bookmarks', labelKey: 'source.bookmarks', descKey: 'source.bookmarksDesc', placeholderKey: 'source.bookmarksPlaceholder' },
  { id: 'dir', labelKey: 'source.dir', descKey: 'source.dirDesc', placeholderKey: 'source.dirPlaceholder' },
]
