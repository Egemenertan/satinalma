import { UserRole } from './types'

// Rol etiketleri ve açıklamaları
export const roleLabels: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Yönetici',
  user: 'Kullanıcı',
  site_personnel: 'Şantiye Personeli',
  site_manager: 'Şantiye Yöneticisi',
  warehouse_manager: 'Depo Yöneticisi',
  purchasing_officer: 'Satın Alma Sorumlusu',
  santiye_depo: 'Şantiye Depo',
  santiye_depo_siparis: 'Şantiye Depo (Sipariş)',
  santiye_depo_yonetici: 'Şantiye Depo Yöneticisi',
  department_head: 'Departman Yöneticisi'
}

export const roleDescriptions: Record<UserRole, string> = {
  admin: 'Sistem yönetimi ve kullanıcı kontrolü',
  manager: 'Yönetici yetkileri ve onay süreçleri',
  user: 'Temel kullanıcı yetkileri',
  site_personnel: 'Sadece talep görüntüleme yetkisi',
  site_manager: 'Talep yönetimi ve onay yetkisi',
  warehouse_manager: 'Dashboard, talep, ürün ve marka yönetimi yetkisi',
  purchasing_officer: 'Dashboard, talep ve sipariş yönetimi yetkisi',
  santiye_depo: 'Tüm satın alma taleplerini görüntüleme yetkisi',
  santiye_depo_siparis: 'Şantiye depo yetkileri ve siparişler sayfası',
  santiye_depo_yonetici: 'Depo işlemleri ve talep onaylama yetkisi (Şantiye Depo + Site Manager)',
  department_head: 'GMO departman bazlı talep onay yetkisi'
}

// Rol doğrulama
export const isValidRole = (role: string): role is UserRole => {
  return Object.keys(roleLabels).includes(role as UserRole)
}

// Rol etiketini al
export const getRoleLabel = (role: UserRole): string => {
  return roleLabels[role] || role
}

// Rol açıklamasını al
export const getRoleDescription = (role: UserRole): string => {
  return roleDescriptions[role] || ''
}

// Tüm rolleri al
export const getAllRoles = (): Array<{ value: UserRole; label: string; description: string }> => {
  return Object.entries(roleLabels).map(([value, label]) => ({
    value: value as UserRole,
    label,
    description: roleDescriptions[value as UserRole]
  }))
}

// Rol gruplama ve yetkilendirme
export const roleGroups = {
  full_access: ['admin', 'manager'] as UserRole[], // Tüm sayfalara erişim
  basic_access: ['user'] as UserRole[], // Normal kullanıcı erişimi
  limited_access: ['site_personnel', 'santiye_depo', 'santiye_depo_siparis'] as UserRole[], // Sadece requests sayfası
  site_management: ['site_manager', 'warehouse_manager', 'santiye_depo_yonetici'] as UserRole[], // Dashboard ve requests sayfaları + onay yetkisi
  purchasing_access: ['purchasing_officer'] as UserRole[] // Dashboard, requests, orders ve reports sayfaları
}

export function isSantiyeDepoRole(role?: string | null): boolean {
  return role === 'santiye_depo' || role === 'santiye_depo_siparis'
}

export function normalizeAccessPath(path: string): string {
  if (!path) return '/'
  const clean = path.split('?')[0].split('#')[0]
  if (clean === '/') return '/'
  return clean.replace(/\/+$/, '') || '/'
}

// Admin kontrolü için helper
const isAdmin = (role: string): boolean => role === 'admin'

// Rol bazlı sayfa erişim kontrolleri
export const canAccessPage = (userRole: UserRole, page: string): boolean => {
  // Admin özel kontrolleri
  if (isAdmin(userRole)) {
    return true // Admin her yere erişebilir (admin sayfası dahil)
  }

  // Admin sayfası ve departman harcama raporları yalnızca admin
  if (
    page === 'admin' ||
    page === '/dashboard/admin' ||
    page.startsWith('/dashboard/admin/') ||
    page === 'reports' ||
    page === '/dashboard/reports' ||
    page.startsWith('/dashboard/reports/')
  ) {
    return isAdmin(userRole)
  }

  // İhale Talepleri detay sayfası (/dashboard/tender-requests/[id]) yalnızca admin ve purchasing_officer
  if (page.startsWith('/dashboard/tender-requests/')) {
    return userRole === 'purchasing_officer'
  }

  // İhale Talepleri listesi yalnızca admin, site_manager ve purchasing_officer rollerine açıktır
  if (page === 'tender-requests' || page === '/dashboard/tender-requests') {
    return userRole === 'site_manager' || userRole === 'purchasing_officer'
  }

  // Manager her yere erişebilir (admin sayfası / raporlar / ihale talepleri hariç — yukarıda kesildi)
  if (userRole === 'manager') {
    return true
  }

  // Site yöneticisi requests, tender-requests, inventory ve all-inventory sayfasına erişebilir.
  // Ürünler sayfası rol ile açılmaz; belirli depoda manage yetkisi layout'ta kontrol edilir.
  if (userRole === 'site_manager') {
    return page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'tender-requests' ||
      page === '/dashboard/tender-requests' ||
      page.startsWith('/dashboard/tender-requests/') ||
      page === 'hakedis' ||
      page === '/dashboard/hakedis' ||
      page.startsWith('/dashboard/hakedis/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory' ||
      page === 'all-inventory' ||
      page === '/dashboard/inventory/all'
  }

  // Depo yöneticisi dashboard, requests, inventory, products, brands
  if (userRole === 'warehouse_manager') {
    return page === 'dashboard' ||
      page === '/dashboard' ||
      page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory' ||
      page === 'all-inventory' ||
      page === '/dashboard/inventory/all' ||
      page === 'products' ||
      page === '/dashboard/products' ||
      page.startsWith('/dashboard/products/') ||
      page === 'brands' ||
      page === '/dashboard/brands' ||
      page.startsWith('/dashboard/brands/')
  }

  // Purchasing officer dashboard, requests, tender-requests, inventory, products, orders, suppliers ve quote-comparison
  if (userRole === 'purchasing_officer') {
    return page === 'dashboard' ||
      page === '/dashboard' ||
      page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'tender-requests' ||
      page === '/dashboard/tender-requests' ||
      page.startsWith('/dashboard/tender-requests/') ||
      page === 'hakedis' ||
      page === '/dashboard/hakedis' ||
      page.startsWith('/dashboard/hakedis/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory' ||
      page === 'products' ||
      page === '/dashboard/products' ||
      page.startsWith('/dashboard/products/') ||
      page === 'orders' ||
      page === '/dashboard/orders' ||
      page.startsWith('/dashboard/orders/') ||
      page === 'suppliers' ||
      page === '/dashboard/suppliers' ||
      page.startsWith('/dashboard/suppliers/') ||
      page === 'quote-comparison' ||
      page === '/dashboard/quote-comparison' ||
      page.startsWith('/dashboard/quote-comparison/') ||
      page === 'contracts' ||
      page === '/dashboard/contracts' ||
      page.startsWith('/dashboard/contracts/') ||
      page === 'hakedis' ||
      page === '/dashboard/hakedis' ||
      page.startsWith('/dashboard/hakedis/') ||
      page === 'invoice-processing' ||
      page === '/dashboard/invoice-processing' ||
      page.startsWith('/dashboard/invoice-processing/')
  }

  // Site personeli sadece requests ve inventory sayfasına erişebilir
  if (userRole === 'site_personnel') {
    return page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory'
  }

  // Department head (GMO için) sadece requests ve inventory sayfalarına erişebilir
  if (userRole === 'department_head') {
    return page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory'
  }

  // Santiye depo sadece requests, inventory ve products sayfasına erişebilir
  if (isSantiyeDepoRole(userRole)) {
    return page === 'requests' ||
      page === '/dashboard/requests' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory' ||
      page === 'products' ||
      page === '/dashboard/products' ||
      page.startsWith('/dashboard/products/') ||
      (userRole === 'santiye_depo_siparis' && (
        page === 'orders' ||
        page === '/dashboard/orders' ||
        page.startsWith('/dashboard/orders/')
      ))
  }

  // Santiye depo yöneticisi - site_manager ile aynı yetkilere sahip (ihale talepleri hariç)
  if (userRole === 'santiye_depo_yonetici') {
    return page === 'requests' ||
      page === '/dashboard/requests' ||
      page === '/dashboard/requests/create' ||
      page.startsWith('/dashboard/requests/') ||
      page === 'hakedis' ||
      page === '/dashboard/hakedis' ||
      page.startsWith('/dashboard/hakedis/') ||
      page === 'inventory' ||
      page === '/dashboard/inventory'
  }


  // Normal kullanıcılar sadece inventory sayfasına erişebilir
  if (userRole === 'user') {
    return page === 'inventory' || page === '/dashboard/inventory'
  }

  return false
}

// Sidebar menü öğelerini filtreleme
export const getAccessibleMenuItems = (userRole: UserRole) => {
  if (userRole === 'site_manager') {
    return ['requests']
  }

  if (userRole === 'warehouse_manager') {
    return ['dashboard', 'requests', 'products', 'brands']
  }

  if (userRole === 'purchasing_officer') {
    return ['dashboard', 'requests', 'products', 'orders', 'suppliers', 'contracts', 'quote-comparison', 'invoice-processing']
  }

  if (userRole === 'site_personnel') {
    return ['requests']
  }

  if (userRole === 'department_head') {
    return ['requests']
  }

  if (userRole === 'santiye_depo') {
    return ['requests', 'products']
  }

  if (userRole === 'santiye_depo_siparis') {
    return ['requests', 'products', 'orders']
  }

  if (userRole === 'santiye_depo_yonetici') {
    return ['requests']
  }


  if (userRole === 'user') {
    return []
  }

  // Admin tüm menülere erişebilir (admin menüsü dahil)
  if (userRole === 'admin') {
    return ['dashboard', 'requests', 'tender-requests', 'offers', 'suppliers', 'contracts', 'hakedis', 'quote-comparison', 'invoice-processing', 'sites', 'orders', 'products', 'brands', 'reports', 'admin', 'settings']
  }

  // Manager tüm menülere erişebilir (admin menüsü, raporlar, ihale talepleri ve hakediş hariç)
  return ['dashboard', 'requests', 'offers', 'suppliers', 'contracts', 'quote-comparison', 'invoice-processing', 'sites', 'orders', 'products', 'brands', 'settings']
}
