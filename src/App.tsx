import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Library from './components/Library'
import Reader from './components/Reader'
import Review from './components/Review'
import WordList from './components/WordList'
import SettingsPage from './components/SettingsPage'
import { db, localDay } from './db'
import { State } from './words'
import { useSettings } from './settings'

type Route =
  | { name: 'library' }
  | { name: 'read'; bookId: number }
  | { name: 'review' }
  | { name: 'words' }
  | { name: 'settings' }

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '')
  const [first, second] = h.split('/')
  if (first === 'read' && Number(second)) return { name: 'read', bookId: Number(second) }
  if (first === 'review') return { name: 'review' }
  if (first === 'words') return { name: 'words' }
  if (first === 'settings') return { name: 'settings' }
  return { name: 'library' }
}

export function navigate(path: string) {
  location.hash = path
}

/** Number of cards waiting today (due reviews + allowed new cards). */
function useReviewCount(): number {
  const { newPerDay } = useSettings()
  return (
    useLiveQuery(async () => {
      const now = new Date()
      const today = localDay(now)
      const all = await db.words.toArray()
      const due = all.filter((w) => w.card.state !== State.New && new Date(w.card.due) <= now).length
      const introduced = all.filter((w) => w.firstReviewDay === today).length
      const fresh = all.filter((w) => w.card.state === State.New).length
      return due + Math.min(fresh, Math.max(0, newPerDay - introduced))
    }, [newPerDay]) ?? 0
  )
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash)
  const reviewCount = useReviewCount()

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.name])

  if (route.name === 'read') return <Reader key={route.bookId} bookId={route.bookId} />

  const tabs: { name: Route['name']; label: string; path: string; badge?: number }[] = [
    { name: 'library', label: '書庫', path: '/' },
    { name: 'review', label: '複習', path: '/review', badge: reviewCount },
    { name: 'words', label: '生字本', path: '/words' },
    { name: 'settings', label: '設定', path: '/settings' },
  ]

  return (
    <div className="app">
      <main className="page">
        {route.name === 'library' && <Library reviewCount={reviewCount} />}
        {route.name === 'review' && <Review />}
        {route.name === 'words' && <WordList />}
        {route.name === 'settings' && <SettingsPage />}
      </main>
      <nav className="tabbar">
        {tabs.map((t) => (
          <a
            key={t.name}
            href={'#' + t.path}
            className={'tab' + (route.name === t.name ? ' active' : '')}
          >
            <TabIcon name={t.name} />
            <span>{t.label}</span>
            {!!t.badge && <span className="badge">{t.badge > 99 ? '99+' : t.badge}</span>}
          </a>
        ))}
      </nav>
    </div>
  )
}

function TabIcon({ name }: { name: string }) {
  const common = {
    width: 24,
    height: 24,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (name) {
    case 'library':
      return (
        <svg {...common}>
          <path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2.5Z" />
          <path d="M6 21h13" />
        </svg>
      )
    case 'review':
      return (
        <svg {...common}>
          <rect x="3" y="6" width="14" height="14" rx="2" />
          <path d="M7 3h12a2 2 0 0 1 2 2v12" />
        </svg>
      )
    case 'words':
      return (
        <svg {...common}>
          <path d="M8 6h13M8 12h13M8 18h13" />
          <circle cx="3.5" cy="6" r="1" />
          <circle cx="3.5" cy="12" r="1" />
          <circle cx="3.5" cy="18" r="1" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
        </svg>
      )
  }
}
