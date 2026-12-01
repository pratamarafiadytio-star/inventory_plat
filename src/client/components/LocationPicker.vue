<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import { MapPin, RotateCcw } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    latitude: number | null
    longitude: number | null
    height?: string
  }>(),
  {
    height: '250px',
  },
)

const emit = defineEmits<{
  'update:latitude': [value: number | null]
  'update:longitude': [value: number | null]
}>()

const DEFAULT_LAT = -6.917464
const DEFAULT_LNG = 107.619123

const mapEl = ref<HTMLDivElement | null>(null)
let map: L.Map | null = null
let marker: L.Marker | null = null

const pinIcon = L.divIcon({
  className: 'stokruang-leaflet-pin',
  html: `<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;background:#0d9488;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.35);transform:rotate(-45deg);"></div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 26],
})

function setMarker(lat: number, lng: number, pan = false) {
  if (!map) return
  if (!marker) {
    marker = L.marker([lat, lng], { draggable: true, icon: pinIcon }).addTo(map)
    marker.on('dragend', () => {
      if (!marker) return
      const pos = marker.getLatLng()
      emit('update:latitude', Number(pos.lat.toFixed(6)))
      emit('update:longitude', Number(pos.lng.toFixed(6)))
    })
  } else {
    marker.setLatLng([lat, lng])
  }
  if (pan) {
    map.setView([lat, lng], map.getZoom())
  }
}

function clearPin() {
  if (marker && map) {
    map.removeLayer(marker)
    marker = null
  }
  emit('update:latitude', null)
  emit('update:longitude', null)
}

onMounted(() => {
  if (!mapEl.value) return
  const initLat = props.latitude ?? DEFAULT_LAT
  const initLng = props.longitude ?? DEFAULT_LNG

  map = L.map(mapEl.value, {
    center: [initLat, initLng],
    zoom: 13,
  })

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(map)

  if (props.latitude !== null && props.longitude !== null) {
    setMarker(props.latitude, props.longitude)
  }

  map.on('click', (ev: L.LeafletMouseEvent) => {
    const lat = Number(ev.latlng.lat.toFixed(6))
    const lng = Number(ev.latlng.lng.toFixed(6))
    setMarker(lat, lng)
    emit('update:latitude', lat)
    emit('update:longitude', lng)
  })

  // Ensure Leaflet calculates container size correctly inside modals/tabs
  window.setTimeout(() => {
    map?.invalidateSize()
  }, 150)
})

watch(
  () => [props.latitude, props.longitude] as const,
  ([lat, lng]) => {
    if (!map) return
    if (lat !== null && lng !== null) {
      setMarker(lat, lng, false)
    } else if (marker) {
      map.removeLayer(marker)
      marker = null
    }
  },
)

onBeforeUnmount(() => {
  if (map) {
    map.remove()
    map = null
    marker = null
  }
})
</script>

<template>
  <div class="map-picker-wrap">
    <div ref="mapEl" class="map-container" :style="{ height }" />
    <div class="map-footer">
      <div style="display: flex; align-items: center; gap: 6px">
        <MapPin :size="14" class="text-brand" />
        <span v-if="latitude !== null && longitude !== null" class="num">
          Koordinat: <strong>{{ latitude.toFixed(6) }}, {{ longitude.toFixed(6) }}</strong>
        </span>
        <span v-else>Klik peta untuk menentukan titik lokasi</span>
      </div>
      <button
        v-if="latitude !== null && longitude !== null"
        type="button"
        class="btn btn-ghost btn-sm"
        @click="clearPin"
      >
        <RotateCcw :size="13" />
        Hapus Pin
      </button>
    </div>
  </div>
</template>
