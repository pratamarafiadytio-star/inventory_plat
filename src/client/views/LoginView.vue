<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Boxes,
  Check,
  Eye,
  EyeOff,
  HelpCircle,
  Lock,
  LogIn,
  Mail,
} from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useBranding } from '@/composables/useBranding'
import { useToast } from '@/composables/useToast'

const REMEMBER_EMAIL_KEY = 'stokruang_saved_email'

const router = useRouter()
const route = useRoute()
const { login, startTransition, finishTransition } = useAuth()
const { branding, loadBranding } = useBranding()
const toast = useToast()

const email = ref('')
const password = ref('')
const showPassword = ref(false)
const rememberMe = ref(false)
const forgotOpen = ref(false)
const submitting = ref(false)
const errorMsg = ref('')
const logoFailed = ref(false)

onMounted(() => {
  loadBranding()
  try {
    const saved = localStorage.getItem(REMEMBER_EMAIL_KEY)
    if (saved) {
      email.value = saved
      rememberMe.value = true
    }
  } catch {}
})

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function handleSubmit() {
  errorMsg.value = ''
  submitting.value = true
  try {
    const cleanEmail = email.value.trim()
    const user = await login(cleanEmail, password.value)

    try {
      if (rememberMe.value && cleanEmail) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail)
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY)
      }
    } catch {}

    startTransition('Memverifikasi kredensial & hak akses...')
    await delay(420)
    startTransition(`Selamat datang, ${user.name}! Menyiapkan ruang kerja...`)
    await delay(520)

    const redirectTarget =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/'
    await router.replace(redirectTarget)
    toast.success(`Selamat datang, ${user.name}!`)
    await delay(180)
    finishTransition()
  } catch (err) {
    finishTransition()
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses login.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login-split-page">
    <section class="login-hero-side">
      <div class="login-hero-bg-orb orb-top" />
      <div class="login-hero-bg-orb orb-mid" />
      <div class="login-hero-rack-blur" />

      <svg
        class="login-wave-divider"
        viewBox="0 0 120 1000"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M120,0 L48,0 C10,165 95,335 38,510 C-12,665 82,835 30,1000 L120,1000 Z"
          fill="url(#rightMintFill)"
        />
        <defs>
          <linearGradient id="rightMintFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e8f6f0" />
            <stop offset="55%" stop-color="#f2f9f5" />
            <stop offset="100%" stop-color="#f5f6f1" />
          </linearGradient>
        </defs>
      </svg>

      <div class="login-hero-inner">
        <div class="login-hero-brand">
          <div class="login-hero-brand-icon" :class="{ 'has-custom': Boolean(branding.storeLogo) && !logoFailed }">
            <img
              v-if="branding.storeLogo && !logoFailed"
              :src="branding.storeLogo"
              :alt="branding.storeName"
              @error="logoFailed = true"
            />
            <Boxes v-else :size="20" />
          </div>
          <span class="login-hero-brand-name">{{ branding.storeName || 'Stokruang' }}</span>
        </div>

        <div class="login-hero-copy">
          <h1 class="login-hero-headline">
            Kelola Inventori Gudang<br />
            lebih Mudah dan Terkontrol
          </h1>
          <p class="login-hero-desc">
            {{ branding.storeName || 'Stokruang' }} adalah sistem inventori gudang yang membantu Anda
            mencatat, memantau, dan mengelola stok, resep atasan, serta pesanan (PO) secara terintegrasi.
          </p>
        </div>

        <div class="login-scene" aria-hidden="true">
          <div class="scene-desk" />

          <div class="scene-boxes">
            <div class="scene-box box-top">
              <div class="box-tape" />
              <div class="box-barcode" />
            </div>
            <div class="scene-box box-bottom-left">
              <div class="box-tape" />
              <div class="box-barcode" />
            </div>
            <div class="scene-box box-bottom-right">
              <div class="box-tape" />
            </div>
          </div>

          <div class="scene-laptop">
            <div class="laptop-lid">
              <div class="laptop-cam" />
              <div class="laptop-screen">
                <aside class="mock-sidebar">
                  <div class="mock-brand">
                    <span class="mock-brand-dot" />
                    <span>{{ branding.storeName || 'Stokruang' }}</span>
                  </div>
                  <div class="mock-nav active">Dashboard</div>
                  <div class="mock-nav">Inventori</div>
                  <div class="mock-nav">Resep Atasan</div>
                  <div class="mock-nav">Pesanan (PO)</div>
                  <div class="mock-nav">Laporan</div>
                </aside>

                <div class="mock-main">
                  <div class="mock-greeting">Selamat datang di {{ branding.storeName || 'Stokruang' }}</div>
                  <div class="mock-kpis">
                    <div class="mock-kpi">
                      <span class="mock-kpi-lbl">Stok Tersedia</span>
                      <strong class="mock-kpi-val">2.420</strong>
                    </div>
                    <div class="mock-kpi">
                      <span class="mock-kpi-lbl">Item</span>
                      <strong class="mock-kpi-val">312</strong>
                    </div>
                    <div class="mock-kpi">
                      <span class="mock-kpi-lbl">Pesanan (PO)</span>
                      <strong class="mock-kpi-val">18</strong>
                    </div>
                  </div>
                  <div class="mock-chart-box">
                    <div class="mock-chart-head">
                      <span>Pergerakan Stok</span>
                      <span class="mock-chart-tag">7 Hari</span>
                    </div>
                    <svg viewBox="0 0 220 72" class="mock-chart-svg">
                      <defs>
                        <linearGradient id="mockChartGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stop-color="#10b981" stop-opacity="0.42" />
                          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
                        </linearGradient>
                      </defs>
                      <line x1="0" y1="18" x2="220" y2="18" stroke="#e5ece8" stroke-width="1" />
                      <line x1="0" y1="38" x2="220" y2="38" stroke="#e5ece8" stroke-width="1" />
                      <line x1="0" y1="58" x2="220" y2="58" stroke="#e5ece8" stroke-width="1" />
                      <path
                        d="M6,56 L42,46 L78,50 L114,34 L150,39 L186,22 L214,12 L214,66 L6,66 Z"
                        fill="url(#mockChartGrad)"
                      />
                      <path
                        d="M6,56 L42,46 L78,50 L114,34 L150,39 L186,22 L214,12"
                        fill="none"
                        stroke="#0d8a64"
                        stroke-width="2.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <circle cx="42" cy="46" r="3" fill="#0d8a64" />
                      <circle cx="114" cy="34" r="3" fill="#0d8a64" />
                      <circle cx="186" cy="22" r="3" fill="#0d8a64" />
                      <circle cx="214" cy="12" r="3.5" fill="#065f46" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
            <div class="laptop-base">
              <div class="laptop-notch" />
            </div>
          </div>

          <div class="scene-plant">
            <div class="plant-leaves">
              <span class="leaf l1" />
              <span class="leaf l2" />
              <span class="leaf l3" />
            </div>
            <div class="plant-pot" />
          </div>

          <div class="scene-clipboard">
            <div class="clip-metal" />
            <div class="clip-sheet">
              <div class="clip-row"><span class="clip-chk" /><span class="clip-line" /></div>
              <div class="clip-row"><span class="clip-chk" /><span class="clip-line" /></div>
              <div class="clip-row"><span class="clip-chk" /><span class="clip-line short" /></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="login-form-side">
      <div class="login-card">
        <div class="login-card-head">
          <div class="login-app-emblem" :class="{ 'has-custom': Boolean(branding.storeLogo) && !logoFailed }">
            <img
              v-if="branding.storeLogo && !logoFailed"
              :src="branding.storeLogo"
              :alt="branding.storeName"
              @error="logoFailed = true"
            />
            <Boxes v-else :size="28" />
          </div>
          <h2 class="login-card-title">{{ branding.storeName || 'Stokruang' }}</h2>
          <p class="login-card-sub">Masuk ke akun Anda</p>
        </div>

        <div v-if="errorMsg" class="alert alert-danger" style="margin-bottom: 14px">
          {{ errorMsg }}
        </div>

        <form class="login-form" autocomplete="on" @submit.prevent="handleSubmit">
          <div class="form-group">
            <label class="form-label" for="login-email">Email Akun</label>
            <div class="input-icon-wrap">
              <Mail :size="16" class="input-icon-left" />
              <input
                id="login-email"
                v-model="email"
                type="email"
                name="email"
                autocomplete="username"
                class="input input-with-icon"
                placeholder="Masukkan email akun"
                required
              />
            </div>
          </div>

          <div class="form-group" style="margin-bottom: 14px">
            <label class="form-label" for="login-password">Kata Sandi</label>
            <div class="input-icon-wrap">
              <Lock :size="16" class="input-icon-left" />
              <input
                id="login-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                name="password"
                autocomplete="current-password"
                class="input input-with-icon input-with-right-btn"
                placeholder="Masukkan kata sandi"
                required
                minlength="6"
              />
              <button
                type="button"
                class="input-eye-btn"
                :title="showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" :size="17" />
                <Eye v-else :size="17" />
              </button>
            </div>
          </div>

          <div class="login-meta-row">
            <label class="login-remember">
              <input v-model="rememberMe" type="checkbox" class="sr-only-check" />
              <span class="custom-check" :class="{ checked: rememberMe }">
                <Check v-if="rememberMe" :size="12" />
              </span>
              <span>Ingat saya</span>
            </label>

            <button type="button" class="login-forgot-btn" @click="forgotOpen = !forgotOpen">
              Lupa password?
            </button>
          </div>

          <div v-if="forgotOpen" class="login-forgot-hint">
            <HelpCircle :size="15" style="flex-shrink: 0; margin-top: 1px" />
            <span>
              Untuk mengatur ulang kata sandi akun Administrator, silakan hubungi pemegang akun
              <strong>Master (Atasan)</strong> melalui menu <strong>Pengaturan &rarr; Manajemen Akun</strong>.
            </span>
          </div>

          <button
            type="submit"
            class="btn btn-primary btn-lg login-submit-btn"
            :disabled="submitting"
          >
            <LogIn :size="18" />
            <span>{{ submitting ? 'Memverifikasi...' : `Masuk ke ${branding.storeName || 'Stokruang'}` }}</span>
          </button>
        </form>

        <div class="login-card-foot-minimal">
          <a
            href="https://daysheet.id"
            target="_blank"
            rel="noopener noreferrer"
            class="login-powered-link"
          >
            <img src="/daysheet-logo.png" alt="DaySheet.id" />
            <span>&copy; {{ new Date().getFullYear() }} <strong>daysheet.id</strong></span>
          </a>
        </div>
      </div>
    </section>
  </div>
</template>
