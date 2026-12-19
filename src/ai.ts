// AI features via the Claude API, called directly from the browser with the
// user's own API key (this app has no server). Loaded lazily with import().
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { getAiConfig, recordUsage, type AiModel } from './aiConfig'

function client(): Anthropic {
  const { apiKey } = getAiConfig()
  if (!apiKey) throw new AiError('還沒設定 API key，請到「設定 → AI」填入。')
  // Browser use is intended here: the key belongs to the user and stays in their browser.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 })
}

export class AiError extends Error {}

/**
 * Server-side refusal fallbacks: if the model declines, the API retries on a
 * fallback model inside the same call. Not offered for Haiku.
 */
function fallbackParams(model: AiModel) {
  if (model === 'claude-haiku-5-5') return {}
  return { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
}

function friendlyError(e: unknown): AiError {
  if (e instanceof AiError) return e
  if (e instanceof Anthropic.AuthenticationError) return new AiError('API key 無效，請到「設定 → AI」檢查。')
  if (e instanceof Anthropic.PermissionDeniedError) return new AiError('這個 API key 沒有使用這個模型的權限。')
  if (e instanceof Anthropic.RateLimitError) return new AiError('請求太頻繁，請稍等一下再試。')
  if (e instanceof Anthropic.BadRequestError) {
    if (/credit balance/i.test(e.message)) return new AiError('API 帳戶的額度用完了，請到 Claude Console 儲值。')
    return new AiError('請求被拒絕：' + e.message)
  }
  if (e instanceof Anthropic.APIConnectionError) return new AiError('連不上 Claude，請檢查網路。')
  if (e instanceof Anthropic.APIError) return new AiError(`Claude 發生錯誤（${e.status}），請稍後再試。`)
  return new AiError('發生錯誤：' + (e as Error).message)
}

const SYSTEM = `你是一位英文家教，學生是母語為繁體中文（台灣）的中級英文學習者，正在讀英文書。
回答一律使用繁體中文（台灣用語），英文例子保持英文。解釋要精準、簡短、口語，不要客套話。`

// ---------- Explain a word or phrase in context ----------

const ExplainSchema = z.object({
  headword: z.string().describe('字典形式：單字用原形（ran → run），片語用常見形式（giving up → give up）'),
  meaning_zh: z.string().describe('在這個句子裡的意思，繁中，15 字以內'),
  part_of_speech: z.string().describe('詞性，例如 v.、n.、adj.、phr. v.、idiom'),
  explanation_zh: z.string().describe('2 到 4 句繁中說明：為什麼在這裡是這個意思、語氣或細微差別、常見用法'),
  example_en: z.string().describe('一個簡單的英文例句，用同樣的意思'),
  example_zh: z.string().describe('例句的繁中翻譯'),
  sentence_zh: z.string().describe('原句的自然繁中翻譯'),
})
export type Explanation = z.infer<typeof ExplainSchema>

export async function explainInContext(term: string, sentence: string, bookTitle: string): Promise<Explanation> {
  const { model } = getAiConfig()
  try {
    const res = await client().beta.messages.parse({
      model,
      max_tokens: 8000,
      output_config: { effort: 'low', format: betaZodOutputFormat(ExplainSchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `書名：${bookTitle || '（未知）'}
句子：${sentence || '（沒有上下文）'}
要解釋的字或片語：${term}

請說明它在這個句子裡的意思。`,
        },
      ],
      ...fallbackParams(model),
    })
    recordUsage(res.model, res.usage)
    if (res.stop_reason === 'refusal') throw new AiError('Claude 拒絕回答這個內容。')
    if (!res.parsed_output) throw new AiError('AI 的回覆格式不完整，請再試一次。')
    return res.parsed_output
  } catch (e) {
    throw friendlyError(e)
  }
}

// ---------- Translate a passage (streamed) ----------

export async function translatePassage(
  passage: string,
  context: string,
  onText: (textSoFar: string) => void,
): Promise<string> {
  const { model } = getAiConfig()
  try {
    const stream = client().beta.messages.stream({
      model,
      max_tokens: 16000,
      output_config: { effort: 'low' },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `上下文（只供參考，不用翻譯）：
${context}

請把下面這段翻成自然的繁體中文。先給翻譯；如果有難懂的片語或句型，再用「重點：」列出 1 到 3 點簡短說明，沒有就不要列。不要加其他標題。

${passage}`,
        },
      ],
      ...fallbackParams(model),
    })
    let text = ''
    stream.on('text', (delta) => {
      text += delta
      onText(text)
    })
    const final = await stream.finalMessage()
    recordUsage(final.model, final.usage)
    if (final.stop_reason === 'refusal') throw new AiError('Claude 拒絕翻譯這段內容。')
    return text
  } catch (e) {
    throw friendlyError(e)
  }
}

// ---------- Chapter comprehension quiz ----------

const QuizSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().describe('英文題目，考理解而不是細節記憶'),
        options: z.array(z.string()).describe('剛好 4 個英文選項'),
        answer_index: z.number().int().describe('正確選項的索引，0 到 3'),
        explanation_zh: z.string().describe('繁中解析：為什麼對、其他選項為什麼錯'),
        quote: z.string().describe('書中支持答案的一句原文（逐字引用）'),
      }),
    )
    .describe('5 題選擇題'),
})
export type Quiz = z.infer<typeof QuizSchema>

export async function makeQuiz(chapterTitle: string, paragraphs: string[]): Promise<Quiz> {
  const { model } = getAiConfig()
  try {
    const res = await client().beta.messages.parse({
      model,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: betaZodOutputFormat(QuizSchema) },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `以下是一本書的一章「${chapterTitle}」。請出 5 題英文選擇題，測驗中級學習者是否真的讀懂：
- 涵蓋主旨、因果、作者觀點、重要細節，至少一題考推論
- 題目和選項用簡單的英文，每題 4 個選項，干擾選項要合理
- 答案位置要分散

<chapter>
${paragraphs.join('\n\n')}
</chapter>`,
        },
      ],
      ...fallbackParams(model),
    })
    recordUsage(res.model, res.usage)
    if (res.stop_reason === 'refusal') throw new AiError('Claude 拒絕為這章出題。')
    const quiz = res.parsed_output
    if (!quiz) throw new AiError('AI 的回覆格式不完整，請再試一次。')
    // Keep only well-formed questions.
    quiz.questions = quiz.questions.filter(
      (q) => q.options.length === 4 && q.answer_index >= 0 && q.answer_index < 4,
    )
    if (!quiz.questions.length) throw new AiError('沒有產生可用的題目，請再試一次。')
    return quiz
  } catch (e) {
    throw friendlyError(e)
  }
}

// ---------- Connection test (free: lists models) ----------

export async function testConnection(): Promise<void> {
  try {
    await client().models.retrieve(getAiConfig().model)
  } catch (e) {
    throw friendlyError(e)
  }
}
