import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { api, type Setting } from '../api'
import { Button, Choice, Field, Input, Select, Switch, Textarea, cn } from '../components/ui'

const TABS = [
  { id: 'transcription', label: 'Transcription' },
  { id: 'captions', label: 'Captions' },
  { id: 'ai', label: 'AI' },
  { id: 'system', label: 'System' },
] as const
type Tab = (typeof TABS)[number]['id']

export function SettingsPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const tab = (TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'transcription') as Tab
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings })
  const health = useQuery({ queryKey: ['health'], queryFn: api.health })
  const presets = useQuery({ queryKey: ['presets'], queryFn: api.presets })
  const [draft, setDraft] = useState<Record<string, string>>({})
  const initial = () => Object.fromEntries((settings.data ?? []).map((s) => [s.key, s.secret ? '' : s.value]))
  useEffect(() => {
    if (settings.data) setDraft(initial())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.data])
  const byKey: Record<string, Setting> = Object.fromEntries((settings.data ?? []).map((s) => [s.key, s]))
  const changes = () => Object.fromEntries(Object.entries(draft).filter(([k, v]) => (byKey[k]?.secret ? v !== '' : v !== byKey[k]?.value)))
  const dirty = Object.keys(changes()).length > 0
  const update = (key: string) => (value: string) => setDraft((d) => ({ ...d, [key]: value }))
  const save = useMutation({
    mutationFn: () => api.saveSettings(changes()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      queryClient.invalidateQueries({ queryKey: ['health'] })
      toast.success('Settings saved')
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 pb-28 sm:px-6">
      <h1 className="display text-[clamp(32px,4vw,48px)]">Settings</h1>
      <Choice label="Settings section" value={tab} onChange={(id) => navigate({ hash: id }, { replace: true })} className="w-full" options={TABS.map((t) => ({ value: t.id, label: t.label }))} />

      {tab === 'transcription' && (
        <Section intro="Speech is turned into text on this computer with Whisper. Nothing is uploaded.">
          <Field label="Accuracy" hint="Accurate (the turbo model) suits most videos. The first video downloads the model: about 0.5 GB for Fast, 1.6 GB for Accurate, 3 GB for Most accurate.">
            <Select value={draft.whisper_model ?? 'turbo'} onChange={(e) => update('whisper_model')(e.target.value)}>
              <option value="small">Fast</option>
              <option value="turbo">Accurate</option>
              <option value="large">Most accurate</option>
            </Select>
          </Field>
          <Field label="Spoken language" hint="A language code like en, es or de. Leave it empty to detect the language for each video.">
            <Input value={draft.language ?? ''} onChange={(e) => update('language')(e.target.value)} placeholder="Detect" maxLength={8} />
          </Field>
          <Field label="Names and words to spell right" hint="Used for every new video. Separate with commas.">
            <Textarea rows={3} value={draft.vocabulary ?? ''} onChange={(e) => update('vocabulary')(e.target.value)} placeholder="Your name, your brand, product names, jargon" />
          </Field>
          <Field label="Run on" hint="Automatic uses an NVIDIA graphics card when one is set up, otherwise the processor.">
            <Choice value={draft.device ?? 'auto'} onChange={update('device')} options={[{ value: 'auto', label: 'Automatic' }, { value: 'cuda', label: 'Graphics card' }, { value: 'cpu', label: 'Processor' }]} />
          </Field>
        </Section>
      )}

      {tab === 'captions' && (
        <Section intro="Defaults for new videos. Every video can still change them in the editor.">
          <Field label="Style for new videos">
            <Select value={draft.default_preset ?? 'punch'} onChange={(e) => update('default_preset')(e.target.value)}>
              {(presets.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Switch
            checked={(draft.face_aware ?? '1') !== '0'}
            onChange={(on) => update('face_aware')(on ? '1' : '0')}
            label={<span className="flex flex-col"><span className="font-semibold">Keep captions off faces</span><span className="text-[13px] text-ink-mute">Finds the speaker's face and moves captions below or above it</span></span>}
          />
        </Section>
      )}

      {tab === 'ai' && (
        <Section intro="Optional. With your own AI model, popcaps can pick the words worth highlighting and add a few emoji. Only the caption text is sent; your video stays here.">
          <Field
            label="OpenRouter API key"
            hint={
              <>
                One key for Gemini, Claude, GPT and more. <a className="font-semibold text-key underline" href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">Create a key</a>. A video costs a fraction of a cent.
              </>
            }
          >
            <Input type="password" autoComplete="off" value={draft.openrouter_api_key ?? ''} onChange={(e) => update('openrouter_api_key')(e.target.value)} placeholder={byKey.openrouter_api_key?.is_set ? `${byKey.openrouter_api_key.value}${byKey.openrouter_api_key.source === 'env' ? '  (from environment)' : ''}` : 'sk-or-…'} className="font-mono" />
          </Field>
          <Field label="Model" hint="Any OpenRouter model id. A fast, cheap model works well.">
            <Input value={draft.llm_model ?? ''} onChange={(e) => update('llm_model')(e.target.value)} className="font-mono" />
          </Field>
        </Section>
      )}

      {tab === 'system' && (
        <Section intro="What popcaps checks before it runs.">
          <ul className="flex flex-col gap-1">
            {(health.data?.checks ?? []).map((c) => (
              <li key={c.name} className="flex items-start gap-3 rounded-[10px] px-2 py-2">
                <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full', c.ok ? 'bg-ok text-white' : c.required ? 'bg-bad text-white' : 'bg-rule text-ink-soft')}>
                  {c.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                </span>
                <span className="flex flex-col">
                  <span className="text-[14.5px] font-semibold">{c.label}</span>
                  <span className="text-[13px] text-ink-mute">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[13px] text-ink-mute">popcaps {health.data?.version}</p>
        </Section>
      )}

      {dirty && (
        <div className="fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
          <div className="pop-in flex items-center gap-3 rounded-[16px] bg-ink py-2 pl-4 pr-2 text-white shadow-xl">
            <span className="text-[14.5px]">You have unsaved changes</span>
            <Button variant="ghost" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setDraft(initial())}>
              Undo
            </Button>
            <Button variant="pop" loading={save.isPending} onClick={() => save.mutate()}>
              Save changes
            </Button>
          </div>
        </div>
      )}
    </main>
  )
}

function Section({ intro, children }: { intro: string; children: ReactNode }) {
  return (
    <section className="sheet rise flex flex-col gap-5 p-5 sm:p-6">
      <p className="text-[15px] leading-relaxed text-ink-soft">{intro}</p>
      {children}
    </section>
  )
}
