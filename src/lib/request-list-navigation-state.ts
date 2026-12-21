export interface RequestsNavigationState {
  page: number
  listView: 'main' | 'it'
  searchTerm: string
  statusFilter: string
  locationFilter: string
  deliveryStatusFilter: string
  onlyMine: boolean
  scrollY: number
}

const NAVIGATION_STATE_KEY = 'purchase_requests_navigation_state'
const FROM_CREATE_KEY = 'requests_scroll_from_create'

const DEFAULT_NAVIGATION_STATE: RequestsNavigationState = {
  page: 1,
  listView: 'main',
  searchTerm: '',
  statusFilter: 'all',
  locationFilter: 'all',
  deliveryStatusFilter: 'all',
  onlyMine: false,
  scrollY: 0,
}

export function isReturningFromRequestCreate(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return sessionStorage.getItem(FROM_CREATE_KEY) === '1'
  } catch {
    return false
  }
}

export function clearReturningFromRequestCreate(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(FROM_CREATE_KEY)
  } catch {
    /* ignore */
  }
}

export function readRequestsNavigationState(): RequestsNavigationState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(NAVIGATION_STATE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RequestsNavigationState> | null
    if (!parsed || typeof parsed !== 'object') return null
    const page = typeof parsed.page === 'number' && Number.isFinite(parsed.page) && parsed.page > 0
      ? Math.floor(parsed.page)
      : 1
    const listView = parsed.listView === 'it' ? 'it' : 'main'
    const scrollY = typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) && parsed.scrollY >= 0
      ? parsed.scrollY
      : 0
    return {
      page,
      listView,
      searchTerm: typeof parsed.searchTerm === 'string' ? parsed.searchTerm : '',
      statusFilter: typeof parsed.statusFilter === 'string' ? parsed.statusFilter : 'all',
      locationFilter: typeof parsed.locationFilter === 'string' ? parsed.locationFilter : 'all',
      deliveryStatusFilter: typeof parsed.deliveryStatusFilter === 'string' ? parsed.deliveryStatusFilter : 'all',
      onlyMine: parsed.onlyMine === true,
      scrollY,
    }
  } catch {
    return null
  }
}

export function writeRequestsNavigationState(partial: Partial<RequestsNavigationState>): void {
  if (typeof window === 'undefined') return
  try {
    const existing = readRequestsNavigationState() ?? DEFAULT_NAVIGATION_STATE
    const next: RequestsNavigationState = {
      ...existing,
      ...partial,
    }
    sessionStorage.setItem(NAVIGATION_STATE_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

export function resetRequestsNavigationState(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(NAVIGATION_STATE_KEY)
  } catch {
    /* ignore */
  }
}
