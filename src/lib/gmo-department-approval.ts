import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeMaterialGroupToken } from './it-workflow'

export const GMO_SITE_ID = '18e8e316-1291-429d-a591-5cec97d235b7'

export type GmoDepartmentApprover = {
  id: string
  email: string | null
  full_name: string | null
  role: string | null
  department: string | null
}

function sameDepartment(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeMaterialGroupToken(a)
  const right = normalizeMaterialGroupToken(b)
  return !!left && left === right
}

/**
 * Departman onayı kuralı (GMO, `departman_onayı_bekliyor`):
 * Kişiler `department_head` ya da `site_manager` arasından seçilir; departmanın
 * GMO'daki ve aktif olması gerekir. Önce `department_head`'e bakılır. O departmanda
 * hiç yoksa (örn. "satış") kural aynı departmandaki `site_manager`'lara geçer.
 */
export function pickGmoDepartmentApprovers<T extends { role: string | null; department: string | null }>(
  people: T[],
  department: string | null | undefined
): T[] {
  const inDepartment = people.filter((person) => sameDepartment(person.department, department))
  const heads = inDepartment.filter((person) => person.role === 'department_head')
  if (heads.length > 0) return heads
  return inDepartment.filter((person) => person.role === 'site_manager')
}

export async function fetchGmoDepartmentApprovers(
  supabase: SupabaseClient,
  department: string | null | undefined
): Promise<GmoDepartmentApprover[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, department')
    .in('role', ['department_head', 'site_manager'])
    .contains('site_id', [GMO_SITE_ID])
    .eq('is_active', true)

  if (error) {
    console.error('❌ GMO departman onaycıları sorgu hatası:', error)
    return []
  }

  return pickGmoDepartmentApprovers((data || []) as GmoDepartmentApprover[], department)
}
