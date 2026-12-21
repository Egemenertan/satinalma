'use client'

import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import {
  Camera,
  Check,
  FileSpreadsheet,
  FileText,
  FileUp,
  ImagePlus,
  PackagePlus,
  Paperclip,
  Trash2,
  X,
} from 'lucide-react'
import {
  TENDER_UNITS,
  formatFileSize,
  type DraftTenderProduct,
} from '@/types/tender'

const MAX_SPEC_FILE_MB = 25
const MAX_PHOTO_MB = 10

const QUICK_CATEGORIES = [
  'Mekanik',
  'Elektrik',
  'Mimari & İnce İşler',
  'Kaba İnşaat',
  'Ekipman & Makine',
  'Mobilya & Dekorasyon',
  'Teknoloji & Altyapı',
  'Özel İmalat',
] as const

interface TenderProductFormModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialProduct?: DraftTenderProduct | null
  onSave: (product: DraftTenderProduct) => void
  showToast: (message: string, type: 'success' | 'error' | 'info') => void
}

function createEmptyDraft(): DraftTenderProduct {
  return {
    localId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    product_name: '',
    category_label: '',
    brand_preference: '',
    quantity: '1',
    unit: 'Adet',
    estimated_unit_price: '',
    technical_specs: '',
    pendingSpecFiles: [],
    spec_files: [],
    pendingPhotos: [],
    photos: [],
  }
}

export function TenderProductFormModal({
  open,
  onOpenChange,
  initialProduct,
  onSave,
  showToast,
}: TenderProductFormModalProps) {
  const [draft, setDraft] = useState<DraftTenderProduct>(createEmptyDraft)
  const [isDraggingSpec, setIsDraggingSpec] = useState(false)
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false)

  const specInputRef = useRef<HTMLInputElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  const isEditing = Boolean(initialProduct)

  useEffect(() => {
    if (open) {
      if (initialProduct) {
        setDraft({
          ...initialProduct,
          pendingSpecFiles: [...initialProduct.pendingSpecFiles],
          spec_files: [...initialProduct.spec_files],
          pendingPhotos: [...initialProduct.pendingPhotos],
          photos: [...initialProduct.photos],
        })
      } else {
        setDraft(createEmptyDraft())
      }
    }
  }, [open, initialProduct])

  const handleAddSpecFiles = (files: FileList | File[]) => {
    const incoming = Array.from(files)
    const valid: File[] = []
    for (const file of incoming) {
      if (file.size > MAX_SPEC_FILE_MB * 1024 * 1024) {
        showToast(`${file.name} çok büyük (maks. ${MAX_SPEC_FILE_MB} MB)`, 'error')
        continue
      }
      valid.push(file)
    }
    if (valid.length > 0) {
      setDraft((prev) => ({
        ...prev,
        pendingSpecFiles: [...prev.pendingSpecFiles, ...valid],
      }))
    }
  }

  const handleAddPhotos = (files: FileList | File[]) => {
    const incoming = Array.from(files)
    const valid: Array<{ file: File; previewUrl: string }> = []
    for (const file of incoming) {
      if (!file.type.startsWith('image/')) {
        showToast(`${file.name} bir görsel dosyası değil`, 'error')
        continue
      }
      if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
        showToast(`${file.name} çok büyük (maks. ${MAX_PHOTO_MB} MB)`, 'error')
        continue
      }
      valid.push({ file, previewUrl: URL.createObjectURL(file) })
    }
    if (valid.length > 0) {
      setDraft((prev) => ({
        ...prev,
        pendingPhotos: [...prev.pendingPhotos, ...valid],
      }))
    }
  }

  const removePendingSpec = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      pendingSpecFiles: prev.pendingSpecFiles.filter((_, i) => i !== idx),
    }))
  }

  const removeUploadedSpec = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      spec_files: prev.spec_files.filter((_, i) => i !== idx),
    }))
  }

  const removePendingPhoto = (idx: number) => {
    setDraft((prev) => {
      const target = prev.pendingPhotos[idx]
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl)
      return {
        ...prev,
        pendingPhotos: prev.pendingPhotos.filter((_, i) => i !== idx),
      }
    })
  }

  const removeUploadedPhoto = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      photos: prev.photos.filter((_, i) => i !== idx),
    }))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.product_name.trim()) {
      showToast('Lütfen ürün / kalem adını girin', 'error')
      return
    }
    const qty = parseFloat(draft.quantity.replace(',', '.'))
    if (!Number.isFinite(qty) || qty <= 0) {
      showToast('Geçerli bir miktar girin', 'error')
      return
    }
    onSave({
      ...draft,
      product_name: draft.product_name.trim(),
    })
    onOpenChange(false)
  }

  const totalSpecs = draft.spec_files.length + draft.pendingSpecFiles.length
  const totalPhotos = draft.photos.length + draft.pendingPhotos.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/50 backdrop-blur-[3px]"
        className="max-w-2xl p-0 gap-0 overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-2xl max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-white">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-neutral-950 text-white flex items-center justify-center shadow-xs">
              <PackagePlus className="h-4 w-4 text-[#00E676]" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-neutral-950 tracking-tight">
                {isEditing ? 'Özel Ürünü Düzenle' : 'Yeni Özel Ürün Oluştur'}
              </DialogTitle>
              <p className="text-xs text-neutral-500 mt-0.5">
                Katalogdan bağımsız ürün tanımı, teknik şartname ve görseller
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 w-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Temel Bilgiler */}
          <div className="space-y-4">
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Ürün / Kalem Adı <span className="text-rose-500">*</span>
              </Label>
              <Input
                value={draft.product_name}
                onChange={(e) => setDraft((p) => ({ ...p, product_name: e.target.value }))}
                placeholder="Örn: 400 kVA Kabinli Dizel Jeneratör veya Özel Cephe Alüminyum Doğrama"
                className="mt-1.5 h-11 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm font-medium placeholder:font-light placeholder:text-neutral-400/80"
                autoFocus
              />
            </div>

            {/* Kategori Etiketi */}
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Kategori / Alan
              </Label>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {QUICK_CATEGORIES.map((cat) => {
                  const active = draft.category_label === cat
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          category_label: active ? '' : cat,
                        }))
                      }
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-medium transition-all border',
                        active
                          ? 'bg-neutral-950 text-white border-neutral-950 shadow-xs'
                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-300 hover:text-neutral-950'
                      )}
                    >
                      {cat}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Miktar, Birim, Marka, Tahmini Birim Fiyat */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs font-medium text-neutral-600">
                  Miktar <span className="text-rose-500">*</span>
                </Label>
                <Input
                  type="number"
                  step="any"
                  min="0.001"
                  value={draft.quantity}
                  onChange={(e) => setDraft((p) => ({ ...p, quantity: e.target.value }))}
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white no-scroll-number"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-neutral-600">Birim</Label>
                <Select
                  value={draft.unit}
                  onValueChange={(val) => setDraft((p) => ({ ...p, unit: val }))}
                >
                  <SelectTrigger className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TENDER_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-neutral-600">Marka / Model</Label>
                <Input
                  value={draft.brand_preference}
                  onChange={(e) => setDraft((p) => ({ ...p, brand_preference: e.target.value }))}
                  placeholder="Tercih / Muadil"
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-neutral-600">Tahmini Birim Fiyat</Label>
                <Input
                  type="number"
                  step="any"
                  min="0"
                  value={draft.estimated_unit_price}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, estimated_unit_price: e.target.value }))
                  }
                  placeholder="Opsiyonel"
                  className="mt-1 h-10 rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm no-scroll-number placeholder:font-light placeholder:text-neutral-400/80"
                />
              </div>
            </div>
          </div>

          {/* Teknik Şartname Bölümü */}
          <div className="space-y-3 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-neutral-700" />
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-700">
                  Teknik Şartname & Özellikler
                </span>
              </div>
              {totalSpecs > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  {totalSpecs} dosya eklendi
                </span>
              )}
            </div>

            <Textarea
              value={draft.technical_specs}
              onChange={(e) => setDraft((p) => ({ ...p, technical_specs: e.target.value }))}
              placeholder="Teknik ölçüler, standartlar (TSE, CE, ISO), malzeme kalitesi, garanti ve montaj şartları..."
              rows={3}
              className="rounded-xl border-neutral-200 bg-neutral-50/50 focus:bg-white text-sm resize-none placeholder:font-light placeholder:text-neutral-400/80"
            />

            {/* Şartname Dosya Yükleme Alanı */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingSpec(true)
              }}
              onDragLeave={() => setIsDraggingSpec(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDraggingSpec(false)
                if (e.dataTransfer.files?.length) {
                  handleAddSpecFiles(e.dataTransfer.files)
                }
              }}
              onClick={() => specInputRef.current?.click()}
              className={cn(
                'group cursor-pointer rounded-xl border border-dashed p-4 transition-all flex items-center justify-between gap-4',
                isDraggingSpec
                  ? 'border-[#00E676] bg-emerald-50/40'
                  : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50/40 hover:bg-neutral-50'
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-white border border-neutral-200/80 flex items-center justify-center text-neutral-600 group-hover:text-neutral-950 transition-colors shadow-2xs">
                  <FileUp className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-neutral-900">
                    Teknik şartname dosyası yükle
                  </p>
                  <p className="text-xs text-neutral-500">
                    PDF, DOCX, XLSX, DWG veya ZIP • Sürükleyip bırakın veya tıklayın (maks. {MAX_SPEC_FILE_MB} MB)
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg text-xs shrink-0 pointer-events-none border-neutral-200"
              >
                Dosya Seç
              </Button>
              <input
                ref={specInputRef}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,.dwg,.dxf,.zip,.rar,.txt,.csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) handleAddSpecFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>

            {/* Eklenen Şartname Dosyaları */}
            {totalSpecs > 0 && (
              <div className="space-y-1.5">
                {draft.spec_files.map((file, idx) => (
                  <div
                    key={`uploaded-spec-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200/70"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Paperclip className="h-3.5 w-3.5 text-neutral-500 shrink-0" />
                      <span className="text-xs font-medium text-neutral-800 truncate">
                        {file.name}
                      </span>
                      <span className="text-[11px] text-neutral-400 shrink-0">
                        {formatFileSize(file.size)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeUploadedSpec(idx)}
                      className="text-neutral-400 hover:text-rose-600 p-1 rounded-md transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {draft.pendingSpecFiles.map((file, idx) => {
                  const isSheet = /\.(xls|xlsx|csv)$/i.test(file.name)
                  return (
                    <div
                      key={`pending-spec-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200/70"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isSheet ? (
                          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 text-neutral-600 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-neutral-800 truncate">
                          {file.name}
                        </span>
                        <span className="text-[11px] text-neutral-400 shrink-0">
                          {formatFileSize(file.size)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingSpec(idx)}
                        className="text-neutral-400 hover:text-rose-600 p-1 rounded-md transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Ürün Fotoğrafları Bölümü */}
          <div className="space-y-3 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-neutral-700" />
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-700">
                  Ürün Fotoğrafları / Referans Görseller
                </span>
              </div>
              {totalPhotos > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-700">
                  {totalPhotos} görsel
                </span>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingPhoto(true)
              }}
              onDragLeave={() => setIsDraggingPhoto(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDraggingPhoto(false)
                if (e.dataTransfer.files?.length) {
                  handleAddPhotos(e.dataTransfer.files)
                }
              }}
              onClick={() => photoInputRef.current?.click()}
              className={cn(
                'group cursor-pointer rounded-xl border border-dashed p-4 transition-all flex items-center justify-between gap-4',
                isDraggingPhoto
                  ? 'border-[#00E676] bg-emerald-50/40'
                  : 'border-neutral-200 hover:border-neutral-400 bg-neutral-50/40 hover:bg-neutral-50'
              )}
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-white border border-neutral-200/80 flex items-center justify-center text-neutral-600 group-hover:text-neutral-950 transition-colors shadow-2xs">
                  <ImagePlus className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-neutral-900">
                    Ürün veya referans fotoğrafı ekle
                  </p>
                  <p className="text-xs text-neutral-500">
                    PNG, JPG, WEBP • Birden fazla görsel seçebilirsiniz (maks. {MAX_PHOTO_MB} MB)
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg text-xs shrink-0 pointer-events-none border-neutral-200"
              >
                Fotoğraf Seç
              </Button>
              <input
                ref={photoInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) handleAddPhotos(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>

            {/* Fotoğraf Önizleme Grid */}
            {totalPhotos > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                {draft.photos.map((photo, idx) => (
                  <div
                    key={`uploaded-photo-${idx}`}
                    className="group relative aspect-square rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100"
                  >
                    <img
                      src={photo.url}
                      alt={photo.name}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeUploadedPhoto(idx)}
                      className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-rose-600"
                      aria-label="Fotoğrafı kaldır"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {draft.pendingPhotos.map((photo, idx) => (
                  <div
                    key={`pending-photo-${idx}`}
                    className="group relative aspect-square rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100"
                  >
                    <img
                      src={photo.previewUrl}
                      alt={photo.file.name}
                      className="h-full w-full object-cover"
                    />
                    {idx === 0 && draft.photos.length === 0 && (
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/70 text-[10px] font-medium text-white backdrop-blur-xs">
                        Kapak
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removePendingPhoto(idx)}
                      className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-rose-600"
                      aria-label="Fotoğrafı kaldır"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-neutral-100 bg-neutral-50/70">
          <p className="text-xs text-neutral-500">
            {totalSpecs > 0 || totalPhotos > 0
              ? `${totalSpecs} şartname • ${totalPhotos} fotoğraf hazır`
              : 'Şartname ve fotoğraf eklemeniz teklif kalitesini artırır'}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-neutral-600"
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              className="rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white px-5 gap-1.5"
            >
              <Check className="h-4 w-4 text-[#00E676]" />
              {isEditing ? 'Değişiklikleri Kaydet' : 'Ürünü Ekle'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
