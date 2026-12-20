import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { del, get, patch, post } from './api'
import { toast } from '../components/toast'

/** List + CRUD hooks for a DRF resource at /api/<resource>/ */
export function useList<T>(resource: string, params?: Record<string, any>, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => [k, String(v)])).toString() : ''
  return useQuery<T[]>({ queryKey: [resource, params ?? {}], queryFn: () => get(`/api/${resource}/${qs === '?' ? '' : qs}`), ...opts })
}

export function useItem<T>(resource: string, id: number | string | null | undefined) {
  return useQuery<T>({ queryKey: [resource, 'item', id], queryFn: () => get(`/api/${resource}/${id}/`), enabled: id != null })
}

export function useInvalidate() {
  const qc = useQueryClient()
  return (...keys: string[]) => {
    for (const k of keys) qc.invalidateQueries({ queryKey: [k] })
    // derived views depend on almost everything
    qc.invalidateQueries({ queryKey: ['dashboard'] })
    qc.invalidateQueries({ queryKey: ['analytics'] })
    qc.invalidateQueries({ queryKey: ['calendar-range'] })
    qc.invalidateQueries({ queryKey: ['notifications'] })
  }
}

export function useCrud<T extends { id: number }>(resource: string, label = 'Item', related: string[] = []) {
  const invalidate = useInvalidate()
  const done = () => invalidate(resource, ...related)
  const onError = (e: any) => toast.error(e.message)
  return {
    create: useMutation({ mutationFn: (body: Partial<T> | Record<string, any>) => post<T>(`/api/${resource}/`, body), onSuccess: done, onError }),
    update: useMutation({ mutationFn: ({ id, ...body }: Partial<T> & { id: number } | Record<string, any>) => patch<T>(`/api/${resource}/${id}/`, body), onSuccess: done, onError }),
    remove: useMutation({ mutationFn: (id: number) => del(`/api/${resource}/${id}/`), onSuccess: () => { done(); toast.success(`${label} deleted`) }, onError }),
    action: useMutation({ mutationFn: ({ id, action, body }: { id?: number; action: string; body?: any }) => post(`/api/${resource}/${id != null ? id + '/' : ''}${action}/`, body), onSuccess: done, onError }),
  }
}

export function useApiQuery<T = any>(key: QueryKey, path: string, opts: { enabled?: boolean; refetchInterval?: number | false; staleTime?: number } = {}) {
  return useQuery<T>({ queryKey: key, queryFn: () => get<T>(path), ...opts })
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

export function useLocalStorage<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : initial } catch { return initial }
  })
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ } }, [key, v])
  return [v, setV] as const
}
