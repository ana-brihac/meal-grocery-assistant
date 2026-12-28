import { NavLink, Outlet } from 'react-router-dom'
import './shell.css'

// The five destinations, ported from the iOS client's tab order.
//
// `short` is the phone tab bar's label. Five tabs across a 320px screen leave
// about 64px each, and "Meal Plan" wraps onto a second line at that width —
// which breaks the fixed tab-bar height and makes one tab taller than its
// neighbours. Only the labels that need shortening have a `short`.
const TABS = [
  { to: '/grocery', label: 'Grocery', icon: ChecklistIcon },
  { to: '/plan', label: 'Meal Plan', short: 'Plan', icon: CalendarIcon },
  { to: '/inventory', label: 'Pantry', icon: BoxIcon },
  { to: '/nutrition', label: 'Nutrition', icon: ChartIcon },
  { to: '/recipes', label: 'Recipes', icon: BookIcon },
]

export function AppShell() {
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <div className="nav-brand">
          <span className="nav-brand-short">P</span>
          <span className="nav-brand-full">Pantry</span>
        </div>
        <ul className="nav-list">
          {TABS.map(({ to, label, short, icon: Icon }) => (
            <li key={to} style={{ display: 'contents' }}>
              {/* The full label is always in the accessible name; only the
                  visible text swaps, and only where a `short` exists. */}
              <NavLink to={to} className="nav-link" aria-label={label}>
                <Icon />
                {/* Short first, so the phone rule can hide the full label with
                    a plain sibling combinator instead of :has(). Only one of the
                    two is ever displayed. */}
                <span aria-hidden="true" className="nav-label">
                  {short && <span className="nav-label-short">{short}</span>}
                  <span className="nav-label-full">{label}</span>
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main className="shell-main">
        <Outlet />
      </main>
    </div>
  )
}

/**
 * Page chrome shared by every screen. `wide` opts into the full content width —
 * used by screens with genuinely multi-column content (the meal-plan grid), so
 * that text-heavy screens keep a readable measure.
 */
export function Page({
  title,
  subtitle,
  actions,
  wide = false,
  children,
}: {
  title: string
  subtitle?: string
  actions?: React.ReactNode
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={wide ? 'shell-content shell-content-wide' : 'shell-content'}>
      <header className="page-header">
        <div>
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  )
}

// --------------------------------------------------------------------------
// Icons — inline SVG so there is no icon font or external request to load.
// currentColor throughout, so the nav's active/hover colours just work.
// --------------------------------------------------------------------------

const svg = {
  className: 'nav-icon',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

function ChecklistIcon() {
  return (
    <svg {...svg}>
      <path d="M3.5 6.5l2 2 3.5-4" />
      <path d="M3.5 17l2 2 3.5-4" />
      <path d="M13 7h8M13 18h8" />
    </svg>
  )
}

function CalendarIcon() {
  return (
    <svg {...svg}>
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  )
}

function BoxIcon() {
  return (
    <svg {...svg}>
      <path d="M3 8l9-4 9 4v8l-9 4-9-4z" />
      <path d="M3 8l9 4 9-4M12 12v8" />
    </svg>
  )
}

function ChartIcon() {
  return (
    <svg {...svg}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  )
}

function BookIcon() {
  return (
    <svg {...svg}>
      <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
      <path d="M5 17a3 3 0 0 1 3-3h11" />
    </svg>
  )
}
