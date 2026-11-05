export interface Word {
  text: string
  start: number
  end: number
  emph: boolean | null
  emoji: string | null
  br: boolean
}

export type ProjectStatus = 'preparing' | 'ready' | 'failed'
export type JobStatus = 'queued' | 'running' | 'done' | 'failed'
export type Format = 'mp4' | 'mov' | 'webm' | 'srt' | 'vtt' | 'ass'

export interface Layout {
  position?: number | null
  emphasis?: 'auto' | 'manual' | 'off'
  face_aware?: boolean
  vocabulary?: string[]
  language?: string
}

export interface Job {
  id: string
  project_id: string
  kind: 'prepare' | 'transcribe' | 'export'
  status: JobStatus
  progress: number
  stage: string | null
  error: string | null
  options: { formats?: Format[]; quality?: string }
  outputs: { format: Format; name: string; size: number }[]
  created_at: string
}

export interface ProjectSummary {
  id: string
  title: string
  status: ProjectStatus
  stage: string | null
  progress: number
  error: string | null
  source: string
  width: number | null
  height: number | null
  duration: number | null
  preset_id: string
  created_at: string
  updated_at: string
}

export interface Project extends ProjectSummary {
  fps: number | null
  language: string | null
  model: string | null
  words: Word[]
  style: Partial<Preset>
  layout: Layout
  faces: { t: number; x: number; y: number; w: number; h: number }[] | null
  jobs: Job[]
}

export interface Preset {
  id: string
  name: string
  description: string
  builtin?: boolean
  font: string
  size: number
  case: 'upper' | 'lower' | 'none'
  spacing: number
  punctuation: boolean
  text_color: string
  active_color: string
  emphasis_color: string
  outline_color: string
  outline: number
  shadow_color: string
  shadow_alpha: number
  shadow: number
  blur: number
  box: 'none' | 'word' | 'line'
  box_color: string
  box_alpha: number
  mode: 'group' | 'karaoke' | 'reveal'
  max_words: number
  max_chars: number
  lines: number
  inactive_alpha: number
  position: number
  enter: 'none' | 'pop' | 'fade' | 'slide' | 'drop' | 'bounce'
  active_anim: 'none' | 'pop' | 'grow'
  active_scale: number
  emphasis_scale: number
  tilt: number
  emoji_size: number
}

export interface Card {
  start: number
  end: number
  indices: number[]
  emphasis: number[]
}

export interface Compiled {
  ass: string
  emoji: { emoji: string; start: number; end: number; x: number; y: number; size: number; url: string }[]
  cards: Card[]
  preset: Preset
  position: number
  position_reason: string
}

export interface FontInfo {
  name: string
  family: string
  bundled: boolean
  url: string
}

export interface Setting {
  key: string
  value: string
  is_set: boolean
  secret: boolean
  source: 'app' | 'env' | 'default'
  env: string
  description: string
}

export interface Check {
  name: string
  label: string
  ok: boolean
  detail: string
  required: boolean
}

export interface Health {
  version: string
  checks: Check[]
  queue: { queued: number; running: number }
  worker: boolean
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body instanceof FormData ? init.headers : { 'Content-Type': 'application/json', ...init?.headers },
  })
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) message = body.detail.map((d: { msg: string }) => d.msg).join(', ')
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, response.status)
  }
  return response.json() as Promise<T>
}

const json = (body: unknown) => JSON.stringify(body)

export const api = {
  health: () => request<Health>('/api/health'),
  settings: () => request<Setting[]>('/api/settings'),
  saveSettings: (values: Record<string, string | null>) =>
    request<Setting[]>('/api/settings', { method: 'PUT', body: json({ values }) }),
  models: () => request<{ id: string; name: string }[]>('/api/models'),

  presets: () => request<Preset[]>('/api/presets'),
  savePreset: (name: string, preset_id: string, style: Partial<Preset>) =>
    request<Preset>('/api/presets', { method: 'POST', body: json({ name, preset_id, style }) }),
  deletePreset: (id: string) => request<{ deleted: string }>(`/api/presets/${id}`, { method: 'DELETE' }),
  fonts: () => request<FontInfo[]>('/api/fonts'),
  uploadFont: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<FontInfo>('/api/fonts', { method: 'POST', body: form })
  },
  emoji: () => request<string[]>('/api/emoji'),

  projects: () => request<ProjectSummary[]>('/api/projects'),
  project: (id: string) => request<Project>(`/api/projects/${id}`),
  upload: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<Project>('/api/projects', { method: 'POST', body: form })
  },
  link: (url: string) => request<Project>('/api/projects/link', { method: 'POST', body: json({ url }) }),
  patch: (id: string, body: Partial<Pick<Project, 'title' | 'words' | 'preset_id' | 'style' | 'layout'>>) =>
    request<Project>(`/api/projects/${id}`, { method: 'PATCH', body: json(body) }),
  remove: (id: string) => request<{ deleted: string }>(`/api/projects/${id}`, { method: 'DELETE' }),
  retry: (id: string) => request<Job>(`/api/projects/${id}/retry`, { method: 'POST' }),
  compile: (id: string, body: { words?: Word[]; preset_id?: string; style?: Partial<Preset>; layout?: Layout }) =>
    request<Compiled>(`/api/projects/${id}/compile`, { method: 'POST', body: json(body) }),
  edit: (id: string, start: number, end: number, text: string) =>
    request<{ words: Word[] }>(`/api/projects/${id}/edit`, { method: 'POST', body: json({ start, end, text }) }),
  resync: (id: string, start: number, end: number) =>
    request<{ words: Word[] }>(`/api/projects/${id}/resync`, { method: 'POST', body: json({ start, end }) }),
  ai: (id: string, emoji: boolean) =>
    request<{ words: Word[] }>(`/api/projects/${id}/ai?emoji_too=${emoji}`, { method: 'POST' }),
  transcribe: (id: string, body: { model?: string; language?: string; vocabulary?: string[] }) =>
    request<Job>(`/api/projects/${id}/transcribe`, { method: 'POST', body: json(body) }),
  exportVideo: (id: string, formats: Format[], quality: string) =>
    request<Job>(`/api/projects/${id}/exports`, { method: 'POST', body: json({ formats, quality }) }),
  job: (id: string) => request<Job>(`/api/jobs/${id}`),
}

export const fileUrl = (job: Job, name: string) => `/api/jobs/${job.id}/files/${encodeURIComponent(name)}`
