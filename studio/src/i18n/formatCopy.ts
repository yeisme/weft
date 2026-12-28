import type { BlobFactsDTO } from '../api/types.gen'

/** Every fact worth reading. `views` only tells the interface which extra pictures there are. */
type FactName = Exclude<keyof BlobFactsDTO, 'views'>

const names: Record<FactName, [string, string]> = {
  camera: ['Camera', '相机'], lens: ['Lens', '镜头'], shutter: ['Shutter speed', '快门速度'],
  aperture: ['Aperture', '光圈'], iso: ['ISO', '感光度'], focal_mm: ['Focal length (mm)', '焦距（毫米）'],
  taken_at: ['Taken on', '拍摄时间'], layers: ['Layers', '图层'], frames: ['Frames', '帧数'],
  fps: ['Frames per second', '每秒帧数'], video_codec: ['Video codec', '视频编码'], audio_codec: ['Audio codec', '音频编码'],
  title: ['Title', '标题'], author: ['Author', '作者'], pages: ['Pages', '页数'], slides: ['Slides', '幻灯片数'],
  words: ['Words', '字数'], sheets: ['Worksheets', '工作表'], grid: ['First cells', '表格开头'],
  font_family: ['Font family', '字体家族'], font_style: ['Style', '字形样式'], faces: ['Faces', '字型数'],
  glyphs: ['Glyphs', '字形数'], axes: ['Variation axes', '可变轴'], triangles: ['Triangles', '三角面数'],
  vertices: ['Vertices', '顶点数'], materials: ['Materials', '材质数'], animations: ['Animations', '动画数'],
  entries: ['Files', '文件数'],
}

const families: Record<string, [string, string]> = {
  photo: ['Photos', '照片'], raw: ['Camera RAW', 'RAW 照片'], vector: ['Vector art', '矢量图'], design: ['Design files', '设计文件'],
  font: ['Fonts', '字体'], model: ['3D models', '3D 模型'], book: ['Books and PDF', '书和 PDF'], sheet: ['Tables', '表格'],
  slides: ['Slides', '幻灯片'], doc: ['Documents', '文稿'], code: ['Code', '代码'], web: ['Web pages', '网页'], archive: ['Archives', '压缩包'],
}

/** What people call a family of formats, for a search such as `type:font`. */
export const familyName = (id: string, locale: string) => families[id]?.[locale === 'zh-CN' ? 1 : 0]

export function factRows(facts: BlobFactsDTO | undefined, locale: string) {
  if (!facts) return []
  return (Object.keys(names) as FactName[]).flatMap(key => {
    const value = facts[key]
    if (value == null) return []
    let text = String(value)
    if (key === 'axes') text = facts.axes!.map(a => `${a.tag} ${a.min}–${a.max} (${a.default})`).join(', ')
    if (key === 'sheets') text = facts.sheets!.map(s => `${s.name} (${s.rows} × ${s.cols})`).join(', ')
    if (key === 'grid') text = facts.grid!.map(row => row.join(' · ')).join('\n')
    if (key === 'layers') text = facts.layers!.join(', ')
    return [{ key, label: names[key][locale === 'zh-CN' ? 1 : 0], text }]
  })
}

export function formatCopy(locale: string) {
  const zh = locale === 'zh-CN'
  const notes: Record<string, string> = {
    pending: zh ? '正在生成预览' : 'Making a preview',
    client: zh ? '还没有画出预览' : 'No preview yet',
    unsupported: zh ? '这种格式没有封面' : 'This format has no cover',
    needs_tool: zh ? '这台电脑画不出它的封面' : 'This computer cannot draw its cover',
    missing_parts: zh ? '缺少它引用的文件，画不出模型' : 'Files it refers to are missing',
    damaged: zh ? '文件可能已损坏，读不出来' : 'The file may be damaged',
    too_large: zh ? '文件太大，没有生成封面' : 'Too large for a cover',
    encrypted: zh ? '文件有密码保护' : 'Protected with a password',
    timeout: zh ? '生成封面用时太久，已停止' : 'Making the cover took too long',
    not_loaded: zh ? '封面没能载入' : 'The cover did not load',
  }
  return {
    notes,
    download: zh ? '下载原文件' : 'Download original',
    open: zh ? '用默认应用打开' : 'Open in default app',
    unavailable: zh ? '无法在这台电脑上打开文件。' : 'This computer could not open the file.',
    cover: zh ? '封面' : 'Cover',
    text: zh ? '文本' : 'Text',
    film: zh ? '浏览器放不了这种视频，可以用其他应用打开' : 'Browsers cannot play this film. Open it in another app.',
    playback: zh ? '此浏览器无法播放这个文件。' : 'This browser cannot play the file.',
    tooLarge: (name: string) => zh ? `${name} 超过上传大小限制。` : `${name} exceeds the upload size limit.`,
    skipped: zh ? '已跳过的文件类型' : 'Skipped file types',
  }
}
