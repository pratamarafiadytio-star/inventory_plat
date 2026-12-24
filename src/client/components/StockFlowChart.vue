<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowDownToLine, ArrowUpFromLine, BarChart3, TrendingUp } from 'lucide-vue-next'
import type { StockFlowPoint } from '@shared/types'
import { formatDateShortID } from '@/lib/format'
import { useI18n } from '@/composables/useI18n'

const { isEn } = useI18n()

const props = defineProps<{
  stockIn: StockFlowPoint[]
  stockOut: StockFlowPoint[]
}>()

const rangeDays = ref<7 | 14 | 30>(14)
const chartStyle = ref<'bar' | 'area'>('bar')
const hoveredIdx = ref<number | null>(null)

interface DayBucket {
  iso: string
  shortLabel: string
  fullLabel: string
  masuk: number
  keluar: number
  net: number
}

function toLocalISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const buckets = computed<DayBucket[]>(() => {
  const days = rangeDays.value
  const now = new Date()
  const inMap = new Map<string, number>()
  const outMap = new Map<string, number>()

  for (const r of props.stockIn) {
    const k = (r.tanggal || '').slice(0, 10)
    if (k) inMap.set(k, (inMap.get(k) || 0) + (Number(r.jumlah) || 0))
  }
  for (const r of props.stockOut) {
    const k = (r.tanggal || '').slice(0, 10)
    if (k) outMap.set(k, (outMap.get(k) || 0) + (Number(r.jumlah) || 0))
  }

  const arr: DayBucket[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const iso = toLocalISO(d)
    const masuk = inMap.get(iso) || 0
    const keluar = outMap.get(iso) || 0
    const shortMonth = d.toLocaleDateString('id-ID', { month: 'short' })
    arr.push({
      iso,
      shortLabel: `${d.getDate()} ${shortMonth}`,
      fullLabel: formatDateShortID(iso),
      masuk,
      keluar,
      net: masuk - keluar,
    })
  }
  return arr
})

const totalMasuk = computed(() => buckets.value.reduce((s, b) => s + b.masuk, 0))
const totalKeluar = computed(() => buckets.value.reduce((s, b) => s + b.keluar, 0))
const netFlow = computed(() => totalMasuk.value - totalKeluar.value)

const SVG_W = 760
const SVG_H = 250
const PAD = { top: 20, right: 18, bottom: 36, left: 46 }
const PLOT_W = SVG_W - PAD.left - PAD.right
const PLOT_H = SVG_H - PAD.top - PAD.bottom

const maxVal = computed(() => {
  let m = 0
  for (const b of buckets.value) {
    if (b.masuk > m) m = b.masuk
    if (b.keluar > m) m = b.keluar
  }
  if (m <= 4) return 4
  const mag = Math.pow(10, Math.floor(Math.log10(m)))
  const norm = m / mag
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 4 ? 4 : norm <= 5 ? 5 : norm <= 8 ? 8 : 10
  return Math.ceil(step * mag)
})

const yTicks = computed(() => {
  const max = maxVal.value
  return [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: Math.round(max * t),
    y: PAD.top + PLOT_H * (1 - t),
  }))
})

function yFor(val: number): number {
  const max = maxVal.value || 1
  return PAD.top + PLOT_H - (val / max) * PLOT_H
}

const slotW = computed(() => PLOT_W / Math.max(1, buckets.value.length))

function slotCenterX(i: number): number {
  return PAD.left + slotW.value * (i + 0.5)
}

const barWidth = computed(() => {
  const sw = slotW.value
  return Math.max(4, Math.min(18, Math.floor(sw * 0.34)))
})

function shouldShowXLabel(i: number): boolean {
  const n = buckets.value.length
  if (n <= 7) return true
  if (n <= 14) return i % 2 === 0 || i === n - 1
  return i % 5 === 0 || i === n - 1
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]
    const p1 = points[i + 1]
    const cx = ((p0.x + p1.x) / 2).toFixed(1)
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
  }
  return d
}

const masukPoints = computed(() =>
  buckets.value.map((b, i) => ({ x: slotCenterX(i), y: yFor(b.masuk) })),
)
const keluarPoints = computed(() =>
  buckets.value.map((b, i) => ({ x: slotCenterX(i), y: yFor(b.keluar) })),
)

const masukLinePath = computed(() => buildSmoothPath(masukPoints.value))
const keluarLinePath = computed(() => buildSmoothPath(keluarPoints.value))

const masukAreaPath = computed(() => {
  const pts = masukPoints.value
  if (pts.length === 0) return ''
  const baseY = (PAD.top + PLOT_H).toFixed(1)
  return `${masukLinePath.value} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`
})

const keluarAreaPath = computed(() => {
  const pts = keluarPoints.value
  if (pts.length === 0) return ''
  const baseY = (PAD.top + PLOT_H).toFixed(1)
  return `${keluarLinePath.value} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`
})

const hoveredBucket = computed(() =>
  hoveredIdx.value !== null ? buckets.value[hoveredIdx.value] || null : null,
)

const tooltipLeftPct = computed(() => {
  if (hoveredIdx.value === null) return 50
  const x = slotCenterX(hoveredIdx.value)
  const pct = (x / SVG_W) * 100
  return Math.max(12, Math.min(88, pct))
})
</script>

<template>
  <section class="card chart-card">
    <div class="card-header chart-card-head">
      <div>
        <h2 class="card-title" style="display: flex; align-items: center; gap: 8px">
          <span class="kpi-icon brand" style="width: 30px; height: 30px; border-radius: 9px">
            <BarChart3 :size="15" />
          </span>
          {{ isEn ? 'Stock In & Stock Out Flow' : 'Arus Barang Masuk & Keluar' }}
        </h2>
        <p class="card-subtitle">
          {{
            isEn
              ? `Daily inventory movement over the last ${rangeDays} days`
              : `Grafik pergerakan stok harian dalam ${rangeDays} hari terakhir`
          }}
        </p>
      </div>

      <div class="chart-controls">
        <div class="preset-seg">
          <button type="button" class="preset-pill" :class="{ active: rangeDays === 7 }" @click="rangeDays = 7">
            {{ isEn ? '7 Days' : '7 Hari' }}
          </button>
          <button type="button" class="preset-pill" :class="{ active: rangeDays === 14 }" @click="rangeDays = 14">
            {{ isEn ? '14 Days' : '14 Hari' }}
          </button>
          <button type="button" class="preset-pill" :class="{ active: rangeDays === 30 }" @click="rangeDays = 30">
            {{ isEn ? '30 Days' : '30 Hari' }}
          </button>
        </div>

        <div class="preset-seg">
          <button
            type="button"
            class="preset-pill"
            :class="{ active: chartStyle === 'bar' }"
            :title="isEn ? 'Bar Chart View' : 'Tampilan Grafik Batang'"
            @click="chartStyle = 'bar'"
          >
            <BarChart3 :size="12" />
            {{ isEn ? 'Bar' : 'Batang' }}
          </button>
          <button
            type="button"
            class="preset-pill"
            :class="{ active: chartStyle === 'area' }"
            :title="isEn ? 'Line Chart View' : 'Tampilan Grafik Garis'"
            @click="chartStyle = 'area'"
          >
            <TrendingUp :size="12" />
            {{ isEn ? 'Line' : 'Garis' }}
          </button>
        </div>
      </div>
    </div>

    <div class="card-body" style="padding-top: 14px">

      <div class="chart-legend-bar">
        <div class="chart-legend-items">
          <span class="chart-legend-pill in">
            <span class="chart-dot in" />
            <ArrowDownToLine :size="12" />
            {{ isEn ? 'Stock In:' : 'Barang Masuk:' }}
            <strong class="num">+{{ totalMasuk }}</strong>
          </span>
          <span class="chart-legend-pill out">
            <span class="chart-dot out" />
            <ArrowUpFromLine :size="12" />
            {{ isEn ? 'Stock Out:' : 'Barang Keluar:' }}
            <strong class="num">-{{ totalKeluar }}</strong>
          </span>
          <span
            class="chart-legend-pill"
            :class="netFlow > 0 ? 'in' : netFlow < 0 ? 'out' : 'neutral'"
          >
            {{ isEn ? 'Net Flow:' : 'Arus Bersih:' }}
            <strong class="num">{{ netFlow > 0 ? '+' : '' }}{{ netFlow }}</strong>
          </span>
        </div>
        <span class="text-xs text-muted">
          {{ isEn ? 'Hover over chart for daily breakdown' : 'Arahkan kursor ke grafik untuk rincian harian' }}
        </span>
      </div>

      <div class="chart-stage" @mouseleave="hoveredIdx = null">
        <svg
          :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
          class="chart-svg"
          role="img"
          aria-label="Grafik arus barang masuk dan keluar"
        >
          <defs>
            <linearGradient id="gradMasukBar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#10b981" />
              <stop offset="100%" stop-color="#0a634b" />
            </linearGradient>
            <linearGradient id="gradKeluarBar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f43f5e" />
              <stop offset="100%" stop-color="#b91c1c" />
            </linearGradient>
            <linearGradient id="gradMasukArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#10b981" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#10b981" stop-opacity="0.01" />
            </linearGradient>
            <linearGradient id="gradKeluarArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.24" />
              <stop offset="100%" stop-color="#f43f5e" stop-opacity="0.01" />
            </linearGradient>
          </defs>

          <g v-for="t in yTicks" :key="t.val">
            <line
              :x1="PAD.left"
              :x2="SVG_W - PAD.right"
              :y1="t.y"
              :y2="t.y"
              :stroke="t.val === 0 ? '#d8dfd9' : '#eef2ef'"
              :stroke-dasharray="t.val === 0 ? undefined : '4 4'"
              stroke-width="1"
            />
            <text
              :x="PAD.left - 8"
              :y="t.y + 4"
              text-anchor="end"
              class="chart-axis-text"
            >
              {{ t.val }}
            </text>
          </g>

          <rect
            v-if="hoveredIdx !== null"
            :x="PAD.left + hoveredIdx * slotW"
            :y="PAD.top"
            :width="slotW"
            :height="PLOT_H"
            fill="#0a634b"
            fill-opacity="0.055"
            rx="6"
          />

          <g v-if="chartStyle === 'bar'">
            <g v-for="(b, i) in buckets" :key="b.iso">

              <rect
                v-if="b.masuk > 0"
                :x="slotCenterX(i) - barWidth - 1.5"
                :y="yFor(b.masuk)"
                :width="barWidth"
                :height="Math.max(3, PAD.top + PLOT_H - yFor(b.masuk))"
                rx="4"
                fill="url(#gradMasukBar)"
                :opacity="hoveredIdx === null || hoveredIdx === i ? 1 : 0.45"
                class="chart-bar"
              />

              <rect
                v-if="b.keluar > 0"
                :x="slotCenterX(i) + 1.5"
                :y="yFor(b.keluar)"
                :width="barWidth"
                :height="Math.max(3, PAD.top + PLOT_H - yFor(b.keluar))"
                rx="4"
                fill="url(#gradKeluarBar)"
                :opacity="hoveredIdx === null || hoveredIdx === i ? 1 : 0.45"
                class="chart-bar"
              />

              <rect
                v-if="b.masuk === 0 && b.keluar === 0"
                :x="slotCenterX(i) - 4"
                :y="PAD.top + PLOT_H - 2"
                width="8"
                height="2"
                rx="1"
                fill="#dde3df"
              />
            </g>
          </g>

          <g v-else>
            <path :d="masukAreaPath" fill="url(#gradMasukArea)" />
            <path :d="keluarAreaPath" fill="url(#gradKeluarArea)" />
            <path :d="masukLinePath" fill="none" stroke="#0d8a64" stroke-width="2.5" stroke-linecap="round" />
            <path :d="keluarLinePath" fill="none" stroke="#e11d48" stroke-width="2.5" stroke-linecap="round" />
            <g v-for="(b, i) in buckets" :key="b.iso">
              <circle
                v-if="b.masuk > 0 || hoveredIdx === i"
                :cx="slotCenterX(i)"
                :cy="yFor(b.masuk)"
                :r="hoveredIdx === i ? 5 : 3.2"
                fill="#ffffff"
                stroke="#0d8a64"
                stroke-width="2.2"
              />
              <circle
                v-if="b.keluar > 0 || hoveredIdx === i"
                :cx="slotCenterX(i)"
                :cy="yFor(b.keluar)"
                :r="hoveredIdx === i ? 5 : 3.2"
                fill="#ffffff"
                stroke="#e11d48"
                stroke-width="2.2"
              />
            </g>
          </g>

          <g v-for="(b, i) in buckets" :key="`lbl-${b.iso}`">
            <text
              v-if="shouldShowXLabel(i)"
              :x="slotCenterX(i)"
              :y="SVG_H - 12"
              text-anchor="middle"
              class="chart-axis-text"
              :class="{ 'chart-axis-active': hoveredIdx === i }"
            >
              {{ b.shortLabel }}
            </text>
          </g>

          <rect
            v-for="(b, i) in buckets"
            :key="`hit-${b.iso}`"
            :x="PAD.left + i * slotW"
            :y="PAD.top"
            :width="slotW"
            :height="PLOT_H + 20"
            fill="transparent"
            style="cursor: pointer"
            @mouseenter="hoveredIdx = i"
            @click="hoveredIdx = hoveredIdx === i ? null : i"
            @touchstart.passive="hoveredIdx = i"
          />
        </svg>

        <div
          v-if="hoveredBucket"
          class="chart-tooltip"
          :style="{ left: `${tooltipLeftPct}%` }"
        >
          <div class="chart-tooltip-date">{{ hoveredBucket.fullLabel }}</div>
          <div class="chart-tooltip-row">
            <span class="chart-dot in" />
            <span>{{ isEn ? 'In' : 'Masuk' }}</span>
            <strong class="num" style="margin-left: auto; color: #6ee7b7">+{{ hoveredBucket.masuk }}</strong>
          </div>
          <div class="chart-tooltip-row">
            <span class="chart-dot out" />
            <span>{{ isEn ? 'Out' : 'Keluar' }}</span>
            <strong class="num" style="margin-left: auto; color: #fda4af">-{{ hoveredBucket.keluar }}</strong>
          </div>
          <div class="chart-tooltip-foot">
            <span>{{ isEn ? 'Net' : 'Selisih' }}</span>
            <strong class="num">{{ hoveredBucket.net > 0 ? '+' : '' }}{{ hoveredBucket.net }}</strong>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
