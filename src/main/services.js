export const CATALOG_VERSION = 2

export const DEPRECATED_SERVICE_REMAP = {
  deepresearch: 'gemini',
  tasks: 'gemini',
  gems: 'gemini',
  whisk: 'flow',
  imagefx: 'flow',
  workspacehub: 'drive',
}

export const SERVICE_GROUPS = [
  { id: 'research',  label: '思考与研究', short: '研究' },
  { id: 'build',     label: '研发与构建', short: '研发' },
  { id: 'creative',  label: '创意与设计', short: '创作' },
  { id: 'workspace', label: 'Workspace AI', short: '办公', collapsible: true },
]

export const LEGACY_SERVICE_DESCS = {
  gemini: '对话 · Deep Research · Gems · 任务',
  notebooklm: '私有资料库 · 音频播客 · 深度问答',
  aimode: 'Google AI Mode 实时检索与多源对比',
  aistudio: 'Prompt 调试 · API 原型 · 模型实验',
  colab: '云端 GPU Notebook 与 Python 算力',
  jules: '异步 GitHub 代码代理',
  firebasestudio: '云端全栈 AI 开发工作区',
  vertexai: 'Google Cloud 企业级模型控制台',
  flow: '图像混音与 Veo 视频创作工坊',
  stitch: 'AI 界面原型与设计系统生成',
  labs: '前沿 AI 实验工具总览',
  drive: '云端硬盘与资料检索',
  docs: 'Gemini 辅助文档写作',
  gmail: 'Gemini 智能收件箱与润色',
  sheets: '智能表格与公式生成',
  slides: '演示文稿与 AI 配图',
  calendar: '智能日程与时间规划',
  vids: 'Workspace AI 视频策划与生成',
}

export const DEFAULT_SERVICES = [
  // 思考与研究（默认展开 3 席）
  { id: 'gemini',         name: 'Gemini',           desc: '对话 · 研究 · 任务', url: 'https://gemini.google.com/app',               group: 'research',  iconKey: 'sparkles',     color: '#4285F4', hidden: false, keepAlive: true },
  { id: 'notebooklm',     name: 'NotebookLM',       desc: '资料库 · 音频播客',  url: 'https://notebooklm.google.com/',              group: 'research',  iconKey: 'book-open',    color: '#0F9D58', hidden: false, keepAlive: true },
  { id: 'aimode',         name: 'AI 搜索',          desc: 'AI 实时检索对比',    url: 'https://www.google.com/search?udm=50',        group: 'research',  iconKey: 'search',       color: '#4285F4', hidden: false },
  // 研发与构建（默认展开 4 席 + 可选 2 席）
  { id: 'geminicli',      name: 'Gemini CLI',       desc: '本地文件 · 终端 Agent', url: 'hub://geminicli',                        type: 'terminal', group: 'build', iconKey: 'terminal-square', color: '#1A73E8', hidden: false, keepAlive: true },
  { id: 'aistudio',       name: 'AI Studio',        desc: '模型调试 · API',     url: 'https://aistudio.google.com/',                group: 'build',     iconKey: 'cpu',          color: '#1A73E8', hidden: false, keepAlive: true },
  { id: 'colab',          name: 'Colab',            desc: '云端 GPU 笔记本',    url: 'https://colab.research.google.com/',          group: 'build',     iconKey: 'terminal',     color: '#F9AB00', hidden: false, keepAlive: true },
  { id: 'jules',          name: 'Jules',            desc: '异步代码代理',       url: 'https://jules.google.com/',                   group: 'build',     iconKey: 'git-branch',   color: '#8E24AA', hidden: false, keepAlive: true },
  { id: 'firebasestudio', name: 'Firebase Studio',  desc: '云端全栈开发',       url: 'https://studio.firebase.google.com/',         group: 'build',     iconKey: 'flame',        color: '#FF6F00', hidden: true,  keepAlive: true },
  { id: 'vertexai',       name: 'Vertex AI Studio', desc: '企业级模型控制台',   url: 'https://console.cloud.google.com/vertex-ai/studio', group: 'build', iconKey: 'cloud',    color: '#4285F4', hidden: true },
  // 创意与设计（默认展开 3 席）
  { id: 'flow',           name: 'Flow',             desc: '图像与 Veo 视频',    url: 'https://labs.google/fx/tools/flow',           group: 'creative',  iconKey: 'clapperboard', color: '#E94235', hidden: false, keepAlive: true },
  { id: 'stitch',         name: 'Stitch',           desc: 'AI 界面原型设计',    url: 'https://stitch.withgoogle.com/',              group: 'creative',  iconKey: 'layout',       color: '#7E57C2', hidden: false },
  { id: 'labs',           name: 'Google Labs',      desc: '前沿 AI 实验工具',   url: 'https://labs.google/',                        group: 'creative',  iconKey: 'flask',        color: '#9B72CB', hidden: false },
  // Workspace AI（默认折叠，组内 4 席 + 可选 3 席）
  { id: 'drive',          name: 'Drive',            desc: '云端硬盘与检索',     url: 'https://drive.google.com/',                   group: 'workspace', iconKey: 'hard-drive',   color: '#0F9D58', hidden: false },
  { id: 'docs',           name: 'Docs',             desc: 'AI 文档写作',        url: 'https://docs.google.com/',                    group: 'workspace', iconKey: 'file-text',    color: '#4285F4', hidden: false },
  { id: 'gmail',          name: 'Gmail',            desc: '智能收件箱润色',     url: 'https://mail.google.com/',                    group: 'workspace', iconKey: 'mail',         color: '#EA4335', hidden: false },
  { id: 'sheets',         name: 'Sheets',           desc: '智能表格与公式',     url: 'https://sheets.google.com/',                  group: 'workspace', iconKey: 'table',        color: '#34A853', hidden: false },
  { id: 'slides',         name: 'Slides',           desc: '演示文稿与配图',     url: 'https://slides.google.com/',                  group: 'workspace', iconKey: 'presentation', color: '#FBBC04', hidden: true },
  { id: 'calendar',       name: 'Calendar',         desc: '智能日程规划',       url: 'https://calendar.google.com/',                group: 'workspace', iconKey: 'calendar',     color: '#1A73E8', hidden: true },
  { id: 'vids',           name: 'Vids',             desc: 'AI 视频策划生成',    url: 'https://vids.google.com/',                    group: 'workspace', iconKey: 'video',        color: '#673AB7', hidden: true },
]

export const WORKFLOW_PRESETS = [
  { id: 'research-flow',   name: '深度研究流', desc: 'Gemini + NotebookLM', primaryId: 'gemini',   secondaryId: 'notebooklm', ratio: 0.52 },
  { id: 'local-code-flow', name: '云地协同流', desc: 'Gemini + Gemini CLI', primaryId: 'gemini',   secondaryId: 'geminicli',  ratio: 0.48 },
  { id: 'dev-flow',        name: 'AI 研发流',  desc: 'AI Studio + Colab',   primaryId: 'aistudio', secondaryId: 'colab',      ratio: 0.50 },
  { id: 'design-flow',     name: '产品设计流', desc: 'Gemini + Stitch',     primaryId: 'gemini',   secondaryId: 'stitch',     ratio: 0.45 },
  { id: 'creative-flow',   name: '创意视频流', desc: 'Gemini + Flow',       primaryId: 'gemini',   secondaryId: 'flow',       ratio: 0.45 },
]

export const DEFAULT_PROMPTS = [
  { id: 'p_struct', title: '深度结构化分析', body: '请从核心结论、关键论据、潜在反例/盲区、以及可执行建议四个维度，对以下内容进行结构化分析：\n\n' },
  { id: 'p_polish', title: '中英专业润色', body: '请优化以下文本的表达，使其更自然、准确、简洁，并保留原意与专业语气：\n\n' },
  { id: 'p_review', title: '代码审查与优化', body: '请以资深工程师视角审查以下代码，指出潜在 Bug、边界条件、性能瓶颈，并给出最小化修改建议：\n\n' },
  { id: 'p_storyboard', title: '视频分镜脚本', body: '请将以下创意拆解为 5 个连续电影感镜头（含景别、运镜、光影风格、画面英文提示词与时长）：\n\n' },
]

export const VERSION = '0.3.0'
