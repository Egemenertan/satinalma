export interface MaterialCategory {
  id: string
  name: string
  type: string
  category_type?: string | null
  icon?: string
  display_name?: string | null
}

export interface MaterialGroup {
  id: string
  name: string
  icon?: string
}

export interface MaterialItem {
  id: string
  name: string
  description?: string
  class?: string
  group?: string
  alt_name?: string
}

export interface CartItem {
  id: string
  material_class: string
  material_group: string
  material_item_name: string
  material_name: string
  material_description: string
  alt_name?: string
  unit: string
  quantity: string
  brand: string
  specifications: string
  purpose: string
  delivery_date: string
  image_urls: string[]
  uploaded_images: File[]
  image_preview_urls: string[]
  product_id?: string
  contract_item_id?: string
  contract_supplier_name?: string
  contract_unit_price?: number
  contract_currency?: string
  contract_remaining_quantity?: number
  contract_end_date?: string | null
}

export interface Site {
  id: string
  name: string
  image_url?: string
}

export interface ModalState {
  type: 'detail' | 'cart' | 'site' | null
  item?: MaterialItem | CartItem | null
  editIndex?: number
}

export interface CategoryTabsProps {
  categories: MaterialCategory[]
  selectedCategory: string
  onCategorySelect: (category: string) => void
  subCategories: MaterialGroup[]
  selectedSubCategory: string
  onSubCategorySelect: (subCategory: string) => void
  isLoading?: boolean
}

export interface MaterialCardProps {
  item: MaterialItem
  isInCart: boolean
  onClick: () => void
  hasContract?: boolean
}

export interface MaterialDetailModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: MaterialItem | null
  materialClass: string
  materialGroup: string
  onAddToCart: (cartItem: CartItem) => void
  editItem?: CartItem | null
  onUpdateItem?: (cartItem: CartItem) => void
  contractOptions?: import('@/lib/contracts').ActiveContractOption[]
}

export interface CartBottomBarProps {
  itemCount: number
  onViewCart: () => void
  onCheckout: () => void
  isVisible: boolean
  flushSidebar?: boolean
}

export interface CartDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: CartItem[]
  onRemoveItem: (id: string, index?: number) => void
  onEditItem: (item: CartItem, index: number) => void
  onCheckout: () => void
}

export interface RequestSummaryProps {
  items: CartItem[]
  site: Site | null
  siteName: string
  onBack: () => void
  onSubmit: () => void
  onRemoveItem: (id: string) => void
  onEditItem: (item: CartItem, index: number) => void
  isLoading: boolean
}

export type PageStep = 'site-selection' | 'shopping'

export const ICON_MAP: Record<string, string> = {
  'İş Araçları': 'Wrench',
  'İnce İşler (Mimari) Malzemeleri': 'Ruler',
  'Mimari Malzemeler': 'Ruler',
  'Kaba İnşaat Malzemeleri': 'Truck',
  'Kaba İnşaat': 'Truck',
  'Mobilizasyon & Demobilizasyon': 'Package2',
  'Mobilyasyon': 'Package2',
  'Mekanik Malzemeleri': 'Settings',
  'Mekanik': 'Settings',
  'Mekanik Malzemeler': 'Settings',
  'Elektrik Malzemeleri': 'Zap',
  'Elektrik': 'Zap',
  'Temizlik Malzemeleri': 'Sparkles',
  'Temizlik': 'Sparkles',
  'İş Sağlığı ve Güvenliği': 'Shield',
  'İş Güvenliği': 'Shield',
  'Güvenlik': 'Shield',
  'Diğer Malzemeler': 'Package',
  'Boyalar': 'Palette',
  'Reklam Ürünleri': 'Sparkles',
  'Kırtasiye Malzemeleri': 'FileText',
  'Ofis Ekipmanları': 'Settings',
  'Ofis Mobilyaları': 'Armchair',
  'Promosyon Ürünleri': 'Target',
  'Mutfak Malzemeleri': 'Package2',
  'Hijyen ve Temizlik': 'Sparkles'
}

export const COLOR_MAP: Record<string, string> = {
  'İş Araçları': '#53131E',
  'İnce İşler (Mimari) Malzemeleri': '#004777',
  'Mimari Malzemeler': '#004777',
  'Kaba İnşaat Malzemeleri': '#FF5E5B',
  'Kaba İnşaat': '#FF5E5B',
  'Mobilizasyon & Demobilizasyon': '#0A0A0A',
  'Mobilyasyon': '#0A0A0A',
  'Mekanik Malzemeleri': '#53131E',
  'Mekanik': '#53131E',
  'Mekanik Malzemeler': '#53131E',
  'Elektrik Malzemeleri': '#004777',
  'Elektrik': '#004777',
  'Temizlik Malzemeleri': '#FF5E5B',
  'Temizlik': '#FF5E5B',
  'İş Sağlığı ve Güvenliği': '#0A0A0A',
  'İş Güvenliği': '#0A0A0A',
  'Güvenlik': '#004777',
  'Diğer Malzemeler': '#0A0A0A',
  'Boyalar': '#FF5E5B',
  'Reklam Ürünleri': '#53131E',
  'Kırtasiye Malzemeleri': '#004777',
  'Ofis Ekipmanları': '#FF5E5B',
  'Ofis Mobilyaları': '#0A0A0A',
  'Promosyon Ürünleri': '#53131E',
  'Mutfak Malzemeleri': '#004777',
  'Hijyen ve Temizlik': '#FF5E5B'
}

/** Genel Merkez Ofisi — ana sınıf (kategori) kart görselleri */
export const CATEGORY_IMAGES: Record<string, string> = {
  'Hijyen ve Temizlik':
    'https://images.unsplash.com/photo-1585421514738-01798e348b17?w=800&q=80',
  'Kırtasiye Malzemeleri':
    'https://images.unsplash.com/photo-1484480974693-6ca0a78fb36b?w=800&q=80',
  'Mutfak Malzemeleri':
    'https://images.unsplash.com/photo-1556911220-bff31c812dba?w=800&q=80',
  'Ofis Ekipmanları':
    'https://images.unsplash.com/photo-1593062096033-9a26b09da705?w=800&q=80',
  'Ofis Mobilyaları':
    'https://images.unsplash.com/photo-1524758631624-e2822e304c36?w=800&q=80',
  'Promosyon Ürünleri':
    'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?w=800&q=80',
  'Reklam Ürünleri':
    'https://images.unsplash.com/photo-1558655146-d09347e92766?w=800&q=80'
}

function normalizeImageKey(value: string | null | undefined): string {
  if (value == null) return ''
  return String(value)
    .toLocaleLowerCase('tr-TR')
    .trim()
    .replace(/\s+/g, ' ')
}

/** DB’deki sınıf adı küçük farklarla gelse bile ofis kategorisi görselini bulur */
export function getCategoryImage(className: string | null | undefined): string | undefined {
  if (className == null || className === '') return undefined
  const trimmed = String(className).trim()
  if (!trimmed) return undefined
  if (CATEGORY_IMAGES[trimmed]) return CATEGORY_IMAGES[trimmed]

  const norm = normalizeImageKey(trimmed)
  const entries = Object.entries(CATEGORY_IMAGES).sort((a, b) => b[0].length - a[0].length)

  for (const [key, url] of entries) {
    const k = normalizeImageKey(key)
    if (norm === k) return url
    if (norm.includes(k) || k.includes(norm)) return url
  }
  return undefined
}

export const GROUP_IMAGES: Record<string, string> = {
  'Defter ve Ajandalar': 'https://images.unsplash.com/photo-1531346878377-a5be20888e57?w=800&q=80',
  'Kalemler': 'https://images.unsplash.com/photo-1455390582262-044cdead277a?w=800&q=80',
  'Zarflar': 'https://images.unsplash.com/photo-1526554850534-7c78330d5f90?w=800&q=80',
  'Genel Kırtasiye': 'https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?w=800&q=80',
  'Kağıt ve Bloklar': 'https://images.unsplash.com/photo-1586281380349-632531db7ed4?w=800&q=80',
  'Dosyalama ve Arşivleme': 'https://images.unsplash.com/photo-1544816155-12df9643f363?w=800&q=80',
  'Yazı ve İşaretleme': 'https://images.unsplash.com/photo-1513151233558-d860c5398176?w=800&q=80',
  'Ofis Araçları': 'https://images.unsplash.com/photo-1625134683123-52e57c251b04?w=800&q=80',
  'Bilgisayar Aksesuarları': 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=800&q=80',
  'Bilgisayar Donanımları': 'https://images.unsplash.com/photo-1593640408182-31c70c8268f5?w=800&q=80',
  'Ofis Mobilyaları': 'https://images.unsplash.com/photo-1524758631624-e2822e304c36?w=800&q=80',
  'Elektronik Cihazlar': 'https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?w=800&q=80',
  'Kurumsal Hediyeler': 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?w=800&q=80',
  'Ofis Hediyeleri': 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?w=800&q=80',
  'İçecek Malzemeleri': 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=800&q=80',
  'Mutfak Temizliği': 'https://images.unsplash.com/photo-1563453392212-326f5e854473?w=800&q=80',
  'Mutfak Eşyaları': 'https://images.unsplash.com/photo-1556911220-bff31c812dba?w=800&q=80',
  'Kişisel Hijyen': 'https://images.unsplash.com/photo-1556228578-0d85b1a4d571?w=800&q=80',
  'Genel Temizlik': 'https://images.unsplash.com/photo-1585421514738-01798e348b17?w=800&q=80'
}

export function getGroupImage(groupName: string | null | undefined): string | undefined {
  if (groupName == null || groupName === '') return undefined
  const trimmed = String(groupName).trim()
  if (!trimmed) return undefined
  if (GROUP_IMAGES[trimmed]) return GROUP_IMAGES[trimmed]

  const norm = normalizeImageKey(trimmed)
  const entries = Object.entries(GROUP_IMAGES).sort((a, b) => b[0].length - a[0].length)

  for (const [key, url] of entries) {
    const k = normalizeImageKey(key)
    if (norm === k) return url
    if (norm.includes(k) || k.includes(norm)) return url
  }
  return undefined
}

export function getIconForClass(className: string | null | undefined): string {
  if (!className) return 'Package'
  const lower = className.toLowerCase()
  const entries = Object.entries(ICON_MAP).sort((a, b) => b[0].length - a[0].length)
  for (const [key, icon] of entries) {
    if (lower.includes(key.toLowerCase())) {
      return icon
    }
  }
  return 'Package'
}

export function getColorForClass(className: string | null | undefined): string {
  if (!className) return '#6b7280'
  const lower = className.toLowerCase()
  const entries = Object.entries(COLOR_MAP).sort((a, b) => b[0].length - a[0].length)
  for (const [key, color] of entries) {
    if (lower.includes(key.toLowerCase())) {
      return color
    }
  }
  return '#6b7280'
}

export function createEmptyCartItem(
  item: MaterialItem,
  materialClass: string,
  materialGroup: string
): CartItem {
  return {
    id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    material_class: materialClass,
    material_group: materialGroup,
    material_item_name: item.name,
    material_name: item.name,
    material_description: item.description || '',
    alt_name: item.alt_name || '',
    unit: '',
    quantity: '',
    brand: '',
    specifications: '',
    purpose: '',
    delivery_date: '',
    image_urls: [],
    uploaded_images: [],
    image_preview_urls: []
  }
}
