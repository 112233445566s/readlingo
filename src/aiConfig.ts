// AI settings kept apart from the rest so the API key never ends up in a backup file.
import { useSyncExternalStore } from 'react'

export type AiModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5'

export const AI_MODELS: { id: AiModel; label: string; note: string }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: '最聰明（預設）・每百萬 token 輸入 $4／輸出 $20' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: '平衡・輸入 $2／輸出 $10' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: '最便宜・輸入 $0.10／輸出 $0.50' },
]

/** USD per 1M tokens [input, output]. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
}

interface AiConfig {
  apiKey: string
  model: AiModel
}

const KEY_STORAGE = 'readlingo.apiKey'
const CONFIG_STORAGE = 'readlingo.ai'
const USAGE_STORAGE = 'readlingo.aiUsage'

let config: AiConfig = load()
const listeners = new Set<() => void>()

function load(): AiConfig {
  let model: AiModel = 'claude-opus-5-5'
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_STORAGE) ?? '{}')
    if (AI_MODELS.some((m) => m.id === saved.model)) model = saved.model
  } catch {
    // ignore
  }
  return { apiKey: localStorage.getItem(KEY_STORAGE) ?? '', model }
}

export function getAiConfig(): AiConfig {
  return config
}

export function setApiKey(apiKey: string) {
  const k = apiKey.trim()
  if (k) localStorage.setItem(KEY_STORAGE, k)
  else localStorage.removeItem(KEY_STORAGE)
  config = { ...config, apiKey: k }
  listeners.forEach((l) => l())
}

export function setModel(model: AiModel) {
  localStorage.setItem(CONFIG_STORAGE, JSON.stringify({ model }))
  config = { ...config, model }
  listeners.forEach((l) => l())
}

export function useAiConfig(): AiConfig {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => config,
  )
}

// ---------- Spending estimate ----------

interface UsageRecord {
  month: string
  usd: number
  calls: number
}

const thisMonth = () => new Date().toISOString().slice(0, 7)

export function getUsage(): UsageRecord {
  try {
    const u = JSON.parse(localStorage.getItem(USAGE_STORAGE) ?? 'null') as UsageRecord | null
    if (u && u.month === thisMonth()) return u
  } catch {
    // ignore
  }
  return { month: thisMonth(), usd: 0, calls: 0 }
}

/** Add one call's estimated cost (from the response's token usage) to this month's total. */
export function recordUsage(model: string, usage: { input_tokens: number; output_tokens: number }) {
  const [inP, outP] = PRICES[model] ?? PRICES['claude-opus-5-5']
  const usd = (usage.input_tokens * inP + usage.output_tokens * outP) / 1e6
  const u = getUsage()
  localStorage.setItem(USAGE_STORAGE, JSON.stringify({ month: u.month, usd: u.usd + usd, calls: u.calls + 1 }))
  listeners.forEach((l) => l())
}

/** Lazily load the AI module so the SDK isn't part of the initial download. */
export const loadAi = () => import('./ai')
