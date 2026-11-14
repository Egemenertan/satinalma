'use client'

import { Briefcase, Building2, ShieldCheck } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { OrgUnitKind } from '@/lib/site-kind'
import { cn } from '@/lib/utils'

type SiteKindTabsProps = {
  value: OrgUnitKind
  onChange: (value: OrgUnitKind) => void
  siteCount?: number
  companyCount?: number
  managementCount?: number
  className?: string
}

export function SiteKindTabs({
  value,
  onChange,
  siteCount,
  companyCount,
  managementCount,
  className,
}: SiteKindTabsProps) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => onChange(next as OrgUnitKind)}
      className={cn('gap-0', className)}
    >
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-gray-200 bg-gray-50 p-1 dark:border-elegant-gray-800 dark:bg-elegant-black/40">
        <TabsTrigger
          value="site"
          className="rounded-lg px-4 py-2.5 text-sm font-semibold data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-sm dark:data-[state=active]:bg-elegant-gray-800 dark:data-[state=active]:text-white"
        >
          <Building2 className="size-4" />
          Şantiyeler
          {siteCount != null && (
            <span className="ml-1 text-xs font-medium text-gray-500">{siteCount}</span>
          )}
        </TabsTrigger>
        <TabsTrigger
          value="company"
          className="rounded-lg px-4 py-2.5 text-sm font-semibold data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-sm dark:data-[state=active]:bg-elegant-gray-800 dark:data-[state=active]:text-white"
        >
          <Briefcase className="size-4" />
          Şirketler
          {companyCount != null && (
            <span className="ml-1 text-xs font-medium text-gray-500">{companyCount}</span>
          )}
        </TabsTrigger>
        <TabsTrigger
          value="management"
          className="rounded-lg px-4 py-2.5 text-sm font-semibold data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-sm dark:data-[state=active]:bg-elegant-gray-800 dark:data-[state=active]:text-white"
        >
          <ShieldCheck className="size-4" />
          Site Yönetimleri
          {managementCount != null && (
            <span className="ml-1 text-xs font-medium text-gray-500">{managementCount}</span>
          )}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
