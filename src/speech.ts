// Pronunciation via the browser's built-in speech synthesis.
let voice: SpeechSynthesisVoice | null | undefined

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis?.getVoices() ?? []
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith('en'))
  const prefer = (re: RegExp) => en.find((v) => re.test(v.name))
  return (
    prefer(/natural|neural|premium|enhanced/i) ??
    en.find((v) => v.lang === 'en-US' && /google|samantha|aria|jenny/i.test(v.name)) ??
    en.find((v) => v.lang === 'en-US') ??
    en[0] ??
    null
  )
}

if ('speechSynthesis' in window) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    voice = pickVoice()
  })
}

export const canSpeak = () => 'speechSynthesis' in window

export function speak(text: string, rate = 0.9) {
  if (!canSpeak()) return
  const synth = window.speechSynthesis
  if (voice === undefined) voice = pickVoice()
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = voice?.lang ?? 'en-US'
  if (voice) u.voice = voice
  u.rate = rate
  synth.speak(u)
}
