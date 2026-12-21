'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { createClient } from '@/lib/supabase/client'
import {
  CONTRACT_UNITS,
  type ContractCategory,
  type ContractDiscipline,
  type ContractOverview,
  type ContractPartyKind,
  type CreateContractItemInput,
} from '@/lib/contracts'
import { createSupplierContract, updateSupplierContract } from '@/services/contracts.service'
import { Plus, Trash2 } from 'lucide-react'

function toDateInput(value: string | null | undefined) {
  return value ? value.slice(0, 10) : ''
}

type LineItem = CreateContractItemInput

const emptyLine = (): LineItem => ({
  material_class: '',
  material_group: '',
  material_item: '',
  unit: 'Kg',
  unit_price: 0,
  currency: 'TRY',
  contracted_quantity: 0,
})

const fieldClass =
  'h-12 w-full rounded-xl border-elegant-gray-200 bg-elegant-gray-50 px-3 text-base text-elegant-black shadow-none placeholder:text-elegant-gray-400 focus-visible:ring-1 focus-visible:ring-elegant-black data-[size=default]:h-12 sm:text-sm'

const labelClass = 'mb-1.5 block text-[11px] font-bold text-elegant-gray-500'

interface ContractDetailsFormProps {
  supplierId: string
  supplierName?: string
  partyKind: ContractPartyKind
  contractCategory: ContractCategory | null
  contractDiscipline?: ContractDiscipline | null
  siteIds: string[]
  summary?: React.ReactNode
  cancelLabel?: string
  initialContract?: ContractOverview | null
  onCancel: () => void
  onCreated?: () => void
  onSaved?: () => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

export function ContractDetailsForm({
  supplierId,
  supplierName,
  partyKind,
  contractCategory,
  contractDiscipline = null,
  siteIds,
  summary,
  cancelLabel = 'Vazgeç',
  initialContract = null,
  onCancel,
  onCreated,
  onSaved,
  showToast,
}: ContractDetailsFormProps) {
  const supabase = createClient()
  const isEditing = Boolean(initialContract?.id)
  const [title, setTitle] = useState(initialContract?.title || '')
  const [contractNo, setContractNo] = useState(initialContract?.contract_no || '')
  const [startDate, setStartDate] = useState(toDateInput(initialContract?.start_date))
  const [endDate, setEndDate] = useState(toDateInput(initialContract?.end_date))
  const [notes, setNotes] = useState(initialContract?.notes || '')
  const [budgetAmount, setBudgetAmount] = useState(
    initialContract?.budget_amount != null ? String(initialContract.budget_amount) : ''
  )
  const [budgetCurrency, setBudgetCurrency] = useState(initialContract?.budget_currency || 'TRY')
  const [items, setItems] = useState<LineItem[]>(
    initialContract?.items.length
      ? initialContract.items.map((item) => ({
          id: item.id,
          material_class: item.material_class || '',
          material_group: item.material_group || '',
          material_item: item.material_item,
          unit: item.unit || 'Kg',
          unit_price: item.unit_price,
          currency: item.currency || 'TRY',
          contracted_quantity: item.contracted_quantity,
        }))
      : [emptyLine()]
  )
  const [classes, setClasses] = useState<string[]>([])
  const [groupsByIndex, setGroupsByIndex] = useState<Record<number, string[]>>({})
  const [materialsByIndex, setMaterialsByIndex] = useState<Record<number, string[]>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadClasses = async () => {
      const client = createClient()
      const { data, error } = await client
        .from('all_materials')
        .select('class')
        .not('class', 'is', null)
        .not('class', 'eq', '')

      if (cancelled) return
      if (error) {
        showToast('Malzeme sınıfları yüklenemedi', 'error')
        return
      }
      setClasses(Array.from(new Set((data || []).map((row) => row.class).filter(Boolean) as string[])).sort())
    }
    void loadClasses()
    return () => {
      cancelled = true
    }
  }, [showToast])

  const loadGroups = async (index: number, materialClass: string) => {
    const { data } = await supabase
      .from('all_materials')
      .select('group')
      .eq('class', materialClass)
      .not('group', 'is', null)

    setGroupsByIndex((prev) => ({
      ...prev,
      [index]: Array.from(new Set((data || []).map((row) => row.group).filter(Boolean) as string[])).sort(),
    }))
  }

  const loadItems = async (index: number, materialClass: string, materialGroup: string) => {
    const { data } = await supabase
      .from('all_materials')
      .select('item_name')
      .eq('class', materialClass)
      .eq('group', materialGroup)
      .not('item_name', 'is', null)

    setMaterialsByIndex((prev) => ({
      ...prev,
      [index]: Array.from(new Set((data || []).map((row) => row.item_name).filter(Boolean) as string[])).sort(),
    }))
  }

  useEffect(() => {
    if (!initialContract) return
    initialContract.items.forEach((item, index) => {
      if (item.material_class) {
        void loadGroups(index, item.material_class)
        if (item.material_group) {
          void loadItems(index, item.material_class, item.material_group)
        }
      }
    })
  }, [initialContract?.id])

  const isItemLocked = (item: LineItem) => {
    if (!item.id || !initialContract) return false
    const current = initialContract.items.find((row) => row.id === item.id)
    if (!current) return false
    return current.delivered_quantity > 0 || current.pending_request_quantity > 0
  }

  const updateItem = (index: number, patch: Partial<LineItem>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }

  const handleSave = async () => {
    const validItems = items.filter((item) => item.material_item && item.unit && item.contracted_quantity > 0)
    if (validItems.length === 0) {
      showToast('En az bir sözleşme kalemi ekleyin (malzeme ve miktar)', 'error')
      return
    }
    if (!endDate) {
      showToast('Sözleşme bitiş tarihi gerekli', 'error')
      return
    }
    const budget = Number(budgetAmount)
    if (!Number.isFinite(budget) || budget <= 0) {
      showToast('Sözleşme bütçesi gerekli', 'error')
      return
    }
    if (!supplierId) {
      showToast('Sözleşme tarafı seçilmedi', 'error')
      return
    }

    setSaving(true)
    try {
      if (isEditing && initialContract) {
        await updateSupplierContract(initialContract.id, {
          title: title || `${supplierName || initialContract.supplier_name} sözleşmesi`,
          contract_no: contractNo,
          start_date: startDate,
          end_date: endDate,
          notes,
          budget_amount: budget,
          budget_currency: budgetCurrency,
          items: validItems,
        })
        showToast('Sözleşme güncellendi', 'success')
        onSaved?.()
      } else {
        await createSupplierContract({
          supplier_id: supplierId,
          party_kind: partyKind,
          contract_category: contractCategory,
          contract_discipline: contractDiscipline,
          site_ids: siteIds,
          title: title || `${supplierName || 'Tedarikçi'} sözleşmesi`,
          contract_no: contractNo,
          start_date: startDate,
          end_date: endDate,
          notes,
          budget_amount: budget,
          budget_currency: budgetCurrency,
          items: validItems,
        })
        showToast('Sözleşme kaydedildi', 'success')
        onCreated?.()
      }
    } catch (error) {
      console.error(error)
      showToast(error instanceof Error ? error.message : 'Sözleşme kaydedilemedi', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        {summary}
        <section className="space-y-4">
          <p className="text-[11px] font-bold text-elegant-gray-500">
            Sözleşme bilgileri
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Başlık</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Çimento çerçeve sözleşmesi"
                className={fieldClass}
              />
            </div>
            <div>
              <label className={labelClass}>Sözleşme no</label>
              <Input
                value={contractNo}
                onChange={(e) => setContractNo(e.target.value)}
                placeholder="SZL-2026-01"
                className={fieldClass}
              />
            </div>
            <div>
              <label className={labelClass}>Başlangıç</label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Bitiş</label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={fieldClass} />
            </div>
            <div>
              <label className={labelClass}>Bütçe</label>
              <Input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="0"
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(e.target.value)}
                className={fieldClass}
              />
            </div>
            <div>
              <label className={labelClass}>Bütçe para birimi</label>
              <Select value={budgetCurrency} onValueChange={setBudgetCurrency}>
                <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="TRY">TRY</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="EUR">EUR</SelectItem>
                  <SelectItem value="GBP">GBP</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-elegant-gray-500">
            Kesilen faturalar bu bütçe üzerinden izlenir. Miktar, irsaliye yüklenince düşer.
          </p>
        </section>

        <section className="mt-8 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-bold text-elegant-gray-500">
              Kalemler
            </p>
            <button
              type="button"
              onClick={() => setItems((prev) => [...prev, emptyLine()])}
              className="inline-flex items-center gap-1 text-sm font-medium text-elegant-black"
            >
              <Plus className="h-4 w-4" />
              Kalem ekle
            </button>
          </div>

          {items.map((item, index) => (
            <div key={index} className="space-y-3 rounded-2xl border border-elegant-gray-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-elegant-black">Kalem {index + 1}</p>
                {items.length > 1 && !isItemLocked(item) && (
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== index))}
                    className="rounded-full p-2 text-elegant-gray-400 hover:bg-elegant-gray-50 hover:text-elegant-black"
                    aria-label="Kalemi kaldır"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass}>Sınıf</label>
                  <Select
                    value={item.material_class}
                    onValueChange={async (value) => {
                      updateItem(index, { material_class: value, material_group: '', material_item: '' })
                      await loadGroups(index, value)
                    }}
                  >
                    <SelectTrigger className={fieldClass}><SelectValue placeholder="Seçin" /></SelectTrigger>
                    <SelectContent>
                      {classes.map((cls) => (
                        <SelectItem key={cls} value={cls}>{cls}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className={labelClass}>Grup</label>
                  <Select
                    value={item.material_group}
                    disabled={!item.material_class}
                    onValueChange={async (value) => {
                      updateItem(index, { material_group: value, material_item: '' })
                      await loadItems(index, item.material_class, value)
                    }}
                  >
                    <SelectTrigger className={fieldClass}><SelectValue placeholder="Seçin" /></SelectTrigger>
                    <SelectContent>
                      {(groupsByIndex[index] || []).map((group) => (
                        <SelectItem key={group} value={group}>{group}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className={labelClass}>Malzeme</label>
                  <Select
                    value={item.material_item}
                    disabled={!item.material_group}
                    onValueChange={(value) => updateItem(index, { material_item: value })}
                  >
                    <SelectTrigger className={fieldClass}><SelectValue placeholder="Seçin" /></SelectTrigger>
                    <SelectContent>
                      {(materialsByIndex[index] || []).map((name) => (
                        <SelectItem key={name} value={name}>{name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className={labelClass}>Birim</label>
                  <Select value={item.unit} onValueChange={(value) => updateItem(index, { unit: value })}>
                    <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CONTRACT_UNITS.map((unit) => (
                        <SelectItem key={unit} value={unit}>{unit}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className={labelClass}>Miktar</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.001"
                    inputMode="decimal"
                    placeholder="0"
                    value={item.contracted_quantity || ''}
                    onChange={(e) => updateItem(index, { contracted_quantity: Number(e.target.value) || 0 })}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Birim fiyat</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0"
                    value={item.unit_price || ''}
                    onChange={(e) => updateItem(index, { unit_price: Number(e.target.value) || 0 })}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Para birimi</label>
                  <Select
                    value={item.currency || 'TRY'}
                    onValueChange={(value) => updateItem(index, { currency: value })}
                  >
                    <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TRY">TRY</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                      <SelectItem value="EUR">EUR</SelectItem>
                      <SelectItem value="GBP">GBP</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          ))}
        </section>

        <section className="mt-8">
          <label className={labelClass}>Not</label>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="İsteğe bağlı açıklama"
            className="min-h-[88px] rounded-xl border-elegant-gray-200 bg-elegant-gray-50 text-base shadow-none focus-visible:ring-1 focus-visible:ring-elegant-black sm:text-sm"
          />
        </section>
      </div>

      <div className="shrink-0 border-t border-elegant-gray-200 bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-5">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-12 rounded-2xl border-elegant-gray-200 sm:w-auto"
            onClick={onCancel}
            disabled={saving}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            className="h-12 rounded-2xl bg-bordeaux text-white hover:bg-bordeaux-700 sm:min-w-[180px]"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? 'Kaydediliyor...' : isEditing ? 'Değişiklikleri kaydet' : 'Sözleşmeyi kaydet'}
          </Button>
        </div>
      </div>
    </div>
  )
}
