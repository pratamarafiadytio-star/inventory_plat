<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Bell,
  Boxes,
  Check,
  ClipboardList,
  Eye,
  EyeOff,
  FileBarChart2,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogIn,
  Mail,
  Package,
  ShieldCheck,
  TrendingUp,
  Truck,
  Warehouse,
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

    startTransition(`Selamat datang, ${user.name}! Menyiapkan ruang kerja...`)
    const redirectTarget =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/'
    await Promise.all([router.replace(redirectTarget), delay(420)])
    toast.success(`Selamat datang, ${user.name}!`)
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
  <div class="auth-shell">
    <section class="auth-hero">
      <div class="auth-hero-glow glow-a" aria-hidden="true" />
      <div class="auth-hero-glow glow-b" aria-hidden="true" />
      <div class="auth-hero-glow glow-c" aria-hidden="true" />

      <svg class="auth-shelf-bg" viewBox="0 0 540 420" fill="none" aria-hidden="true">
        <g stroke="rgba(255,255,255,0.13)" stroke-width="7">
          <line x1="48" y1="64" x2="48" y2="410" />
          <line x1="210" y1="36" x2="210" y2="410" />
          <line x1="372" y1="14" x2="372" y2="410" />
          <line x1="510" y1="0" x2="510" y2="410" />
          <line x1="26" y1="142" x2="528" y2="78" />
          <line x1="26" y1="252" x2="528" y2="206" />
          <line x1="26" y1="358" x2="528" y2="332" />
        </g>
        <g fill="rgba(255,255,255,0.085)">
          <rect x="70" y="72" width="56" height="58" rx="6" />
          <rect x="136" y="64" width="54" height="58" rx="6" />
          <rect x="234" y="44" width="62" height="60" rx="6" />
          <rect x="306" y="36" width="50" height="60" rx="6" />
          <rect x="394" y="22" width="60" height="60" rx="6" />
          <rect x="72" y="182" width="66" height="60" rx="6" />
          <rect x="148" y="176" width="46" height="60" rx="6" />
          <rect x="236" y="160" width="68" height="62" rx="6" />
          <rect x="314" y="152" width="44" height="62" rx="6" />
          <rect x="396" y="140" width="66" height="62" rx="6" />
          <rect x="238" y="276" width="70" height="62" rx="6" />
          <rect x="398" y="264" width="72" height="60" rx="6" />
        </g>
      </svg>

      <svg class="auth-split-wave" viewBox="0 0 260 1000" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M260,0 L76,0 C-18,170 42,355 112,555 C166,710 132,870 42,1000 L260,1000 Z"
          fill="rgba(167, 243, 208, 0.24)"
        />
        <path
          d="M260,0 L146,0 C48,185 88,365 152,560 C202,712 162,872 68,1000 L260,1000 Z"
          fill="url(#rightWaveCanvas)"
        />
        <defs>
          <linearGradient id="rightWaveCanvas" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#effaf5" />
            <stop offset="55%" stop-color="#e9f6f0" />
            <stop offset="100%" stop-color="#f2faf6" />
          </linearGradient>
        </defs>
      </svg>

      <div class="auth-hero-content">
        <div class="auth-hero-top">
          <div class="auth-brand-row">
            <div class="auth-brand-badge" :class="{ 'has-custom': Boolean(branding.storeLogo) && !logoFailed }">
              <img
                v-if="branding.storeLogo && !logoFailed"
                :src="branding.storeLogo"
                :alt="branding.storeName"
                @error="logoFailed = true"
              />
              <Warehouse v-else :size="28" :stroke-width="2.2" />
            </div>
            <span class="auth-brand-text">{{ branding.storeName || 'Stokruang' }}</span>
          </div>

          <div class="auth-copy-block">
            <h1 class="auth-headline">
              Kelola Inventori Gudang<br />
              lebih <span class="auth-hl">Mudah</span> dan <span class="auth-hl">Terkontrol</span>
            </h1>
            <p class="auth-subcopy">
              {{ branding.storeName || 'Stokruang' }} adalah sistem inventori gudang yang membantu Anda mencatat,
              memantau, dan mengelola stok, resep atasan, serta pesanan (PO) secara terintegrasi.
            </p>

            <div class="auth-feature-pills">
              <div class="auth-pill">
                <span class="auth-pill-ico">
                  <Boxes :size="22" :stroke-width="1.9" />
                </span>
                <span class="auth-pill-txt">
                  <strong>Pantau Stok</strong>
                  <small>Real-Time</small>
                </span>
              </div>
              <div class="auth-pill">
                <span class="auth-pill-ico">
                  <TrendingUp :size="22" :stroke-width="1.9" />
                </span>
                <span class="auth-pill-txt">
                  <strong>Laporan</strong>
                  <small>Lengkap</small>
                </span>
              </div>
              <div class="auth-pill">
                <span class="auth-pill-ico">
                  <ShieldCheck :size="22" :stroke-width="1.9" />
                </span>
                <span class="auth-pill-txt">
                  <strong>Aman &amp;</strong>
                  <small>Terpercaya</small>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="auth-showcase" aria-hidden="true">
          <div class="auth-tablet">
            <div class="auth-tablet-screen">
              <aside class="tb-side">
                <div class="tb-brand">
                  <span class="tb-brand-ico"><Warehouse :size="15" /></span>
                  <span>{{ branding.storeName || 'Stokruang' }}</span>
                </div>
                <div class="tb-nav active">
                  <LayoutDashboard :size="15" />
                  <span>Dashboard</span>
                </div>
                <div class="tb-nav">
                  <Package :size="15" />
                  <span>Inventori</span>
                </div>
                <div class="tb-nav">
                  <ClipboardList :size="15" />
                  <span>Resep Atasan</span>
                </div>
                <div class="tb-nav">
                  <Truck :size="15" />
                  <span>Pesanan (PO)</span>
                </div>
                <div class="tb-nav">
                  <FileBarChart2 :size="15" />
                  <span>Laporan</span>
                </div>
              </aside>

              <div class="tb-main">
                <div class="tb-topbar">
                  <span class="tb-title">Dashboard</span>
                  <div class="tb-top-actions">
                    <span class="tb-bell"><Bell :size="15" /><i class="tb-dot" /></span>
                    <span class="tb-avatar">SR</span>
                  </div>
                </div>

                <div class="tb-kpis">
                  <div class="tb-kpi">
                    <div class="tb-kpi-top">
                      <span class="tb-kpi-ico"><Boxes :size="15" /></span>
                      <span class="tb-kpi-lbl">Stok Tersedia</span>
                    </div>
                    <div class="tb-kpi-val">
                      <strong>2.420</strong>
                      <span class="tb-up">&#8593; 12%</span>
                    </div>
                  </div>
                  <div class="tb-kpi">
                    <div class="tb-kpi-top">
                      <span class="tb-kpi-ico"><Package :size="15" /></span>
                      <span class="tb-kpi-lbl">Item</span>
                    </div>
                    <div class="tb-kpi-val">
                      <strong>312</strong>
                      <span class="tb-up">&#8593; 8%</span>
                    </div>
                  </div>
                  <div class="tb-kpi">
                    <div class="tb-kpi-top">
                      <span class="tb-kpi-ico"><Truck :size="15" /></span>
                      <span class="tb-kpi-lbl">Pesanan (PO)</span>
                    </div>
                    <div class="tb-kpi-val">
                      <strong>18</strong>
                      <span class="tb-up">&#8593; 5%</span>
                    </div>
                  </div>
                </div>

                <div class="tb-chart-card">
                  <div class="tb-chart-head">
                    <span>Pergerakan Stok</span>
                    <span class="tb-chart-pill">7 Hari &#9662;</span>
                  </div>
                  <svg viewBox="0 0 340 96" class="tb-chart-svg">
                    <defs>
                      <linearGradient id="tbChartGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="#10b981" stop-opacity="0.32" />
                        <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
                      </linearGradient>
                    </defs>
                    <line x1="0" y1="22" x2="340" y2="22" stroke="#edf3ef" stroke-width="1.2" />
                    <line x1="0" y1="50" x2="340" y2="50" stroke="#edf3ef" stroke-width="1.2" />
                    <line x1="0" y1="78" x2="340" y2="78" stroke="#edf3ef" stroke-width="1.2" />
                    <path
                      d="M12,78 L64,64 L116,68 L168,46 L220,52 L272,26 L326,16 L326,90 L12,90 Z"
                      fill="url(#tbChartGrad)"
                    />
                    <path
                      d="M12,78 L64,64 L116,68 L168,46 L220,52 L272,26 L326,16"
                      fill="none"
                      stroke="#0d9468"
                      stroke-width="3.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                    <circle cx="12" cy="78" r="4" fill="#0d9468" />
                    <circle cx="64" cy="64" r="4" fill="#0d9468" />
                    <circle cx="116" cy="68" r="4" fill="#0d9468" />
                    <circle cx="168" cy="46" r="4" fill="#0d9468" />
                    <circle cx="220" cy="52" r="4" fill="#0d9468" />
                    <circle cx="272" cy="26" r="4" fill="#0d9468" />
                    <circle cx="326" cy="16" r="4.8" fill="#05583f" />
                  </svg>
                </div>
              </div>
            </div>
          </div>

          <svg class="auth-boxes-svg" viewBox="0 0 210 165" fill="none">
            <g>
              <polygon points="58,16 116,4 156,20 98,33" fill="#f3c690" />
              <polygon points="58,16 98,33 98,86 58,68" fill="#d99f62" />
              <polygon points="98,33 156,20 156,72 98,86" fill="#be8145" />
              <polygon points="84,10 100,6 138,22 122,26" fill="#fde4c2" opacity="0.74" />
            </g>
            <g>
              <polygon points="8,66 76,52 124,71 56,87" fill="#f6cc99" />
              <polygon points="8,66 56,87 56,154 8,132" fill="#de9f60" />
              <polygon points="56,87 124,71 124,137 56,154" fill="#ba7d41" />
              <polygon points="39,59 57,55 103,75 85,79" fill="#fee7ca" opacity="0.78" />
              <rect x="16" y="106" width="28" height="12" rx="2.5" fill="#f9ead7" opacity="0.68" transform="skewY(22)" />
            </g>
            <g>
              <polygon points="90,94 148,82 194,100 136,113" fill="#f7cd9a" />
              <polygon points="90,94 136,113 136,161 90,142" fill="#e1a467" />
              <polygon points="136,113 194,100 194,148 136,161" fill="#c18245" />
              <polygon points="114,88 132,84 174,102 156,106" fill="#fee8cb" opacity="0.76" />
            </g>
          </svg>
        </div>
      </div>

      <svg class="auth-bottom-hill" viewBox="0 0 1000 130" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M0,92 C210,20 490,16 740,68 C855,92 938,112 1000,130 L0,130 Z"
          fill="rgba(22, 185, 129, 0.34)"
        />
        <path
          d="M0,104 C240,48 515,44 778,88 C880,106 950,118 1000,130 L0,130 Z"
          fill="url(#bottomHillGrad)"
        />
        <defs>
          <linearGradient id="bottomHillGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#056c4d" />
            <stop offset="48%" stop-color="#149f71" />
            <stop offset="100%" stop-color="#22c18a" />
          </linearGradient>
        </defs>
      </svg>
    </section>

    <section class="auth-form-side">
      <div class="auth-dots-grid" aria-hidden="true">
        <span v-for="n in 16" :key="n" />
      </div>
      <div class="auth-side-blob blob-top" aria-hidden="true" />
      <div class="auth-side-blob blob-bot" aria-hidden="true" />

      <div class="auth-card">
        <div class="auth-card-header">
          <div class="auth-card-brand">
            <div class="auth-card-logo" :class="{ 'has-custom': Boolean(branding.storeLogo) && !logoFailed }">
              <img
                v-if="branding.storeLogo && !logoFailed"
                :src="branding.storeLogo"
                :alt="branding.storeName"
                @error="logoFailed = true"
              />
              <Warehouse v-else :size="34" :stroke-width="2.2" />
            </div>
            <h2 class="auth-card-title">{{ branding.storeName || 'Stokruang' }}</h2>
          </div>
          <p class="auth-card-sub">Masuk ke akun Anda</p>
          <div class="auth-card-divider" aria-hidden="true">
            <span class="auth-divider-dot" />
          </div>
        </div>

        <div v-if="errorMsg" class="alert alert-danger auth-error-box">
          {{ errorMsg }}
        </div>

        <form class="auth-form" autocomplete="on" @submit.prevent="handleSubmit">
          <div class="auth-field">
            <label class="auth-label" for="login-email">
              <Mail :size="16" />
              <span>Email Akun</span>
            </label>
            <div class="auth-input-wrap">
              <Mail :size="19" class="auth-input-ico" />
              <input
                id="login-email"
                v-model="email"
                type="email"
                name="email"
                autocomplete="username"
                class="auth-input"
                placeholder="Masukkan email akun"
                required
              />
            </div>
          </div>

          <div class="auth-field">
            <label class="auth-label" for="login-password">
              <Lock :size="16" />
              <span>Kata Sandi</span>
            </label>
            <div class="auth-input-wrap">
              <Lock :size="19" class="auth-input-ico" />
              <input
                id="login-password"
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                name="password"
                autocomplete="current-password"
                class="auth-input has-right"
                placeholder="Masukkan kata sandi"
                required
                minlength="6"
              />
              <button
                type="button"
                class="auth-eye-btn"
                :title="showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" :size="20" />
                <Eye v-else :size="20" />
              </button>
            </div>
          </div>

          <div class="auth-meta-row">
            <label class="auth-remember">
              <input v-model="rememberMe" type="checkbox" class="sr-only-check" />
              <span class="auth-checkbox" :class="{ checked: rememberMe }">
                <Check v-if="rememberMe" :size="14" :stroke-width="3" />
              </span>
              <span>Ingat saya</span>
            </label>

            <button type="button" class="auth-forgot-link" @click="forgotOpen = !forgotOpen">
              Lupa password?
            </button>
          </div>

          <div v-if="forgotOpen" class="auth-forgot-box">
            <HelpCircle :size="16" style="flex-shrink: 0; margin-top: 2px" />
            <span>
              Untuk reset kata sandi akun Administrator, hubungi pemegang akun
              <strong>Master (Atasan)</strong> melalui menu <strong>Pengaturan &rarr; Manajemen Akun</strong>.
            </span>
          </div>

          <button type="submit" class="auth-submit-btn" :disabled="submitting">
            <LogIn :size="20" />
            <span>{{ submitting ? 'Memverifikasi...' : `Masuk ke ${branding.storeName || 'Stokruang'}` }}</span>
          </button>
        </form>

        <div class="auth-card-footer">
          <a
            href="https://daysheet.id"
            target="_blank"
            rel="noopener noreferrer"
            class="auth-credit-link"
          >
            <ShieldCheck :size="16" class="auth-credit-ico" />
            <span>&copy; {{ new Date().getFullYear() }} <strong>daysheet.id</strong></span>
          </a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.auth-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1.22fr 0.78fr;
  background: linear-gradient(145deg, #f1faf6 0%, #e8f5ef 52%, #f4fbf8 100%);
  overflow: hidden;
  position: relative;
}

.auth-hero {
  position: relative;
  background:
    radial-gradient(circle at 66% 18%, rgba(52, 211, 153, 0.36) 0%, rgba(16, 185, 129, 0.14) 38%, transparent 66%),
    linear-gradient(138deg, #043d2d 0%, #075941 42%, #0c7b57 78%, #129c6f 100%);
  color: #ffffff;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(32px, 4.4vh, 54px) clamp(110px, 11vw, 190px) 0 clamp(44px, 4.6vw, 88px);
  overflow: hidden;
}

.auth-hero-glow {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
}

.auth-hero-glow.glow-a {
  width: 560px;
  height: 560px;
  top: -170px;
  right: 40px;
  background: radial-gradient(circle, rgba(110, 231, 183, 0.34) 0%, rgba(16, 185, 129, 0) 70%);
}

.auth-hero-glow.glow-b {
  width: 440px;
  height: 440px;
  bottom: 40px;
  left: -120px;
  background: radial-gradient(circle, rgba(16, 185, 129, 0.24) 0%, transparent 70%);
}

.auth-hero-glow.glow-c {
  width: 420px;
  height: 420px;
  top: 40%;
  left: 42%;
  background: radial-gradient(circle, rgba(52, 211, 153, 0.16) 0%, transparent 72%);
}

.auth-shelf-bg {
  position: absolute;
  right: clamp(70px, 8vw, 150px);
  bottom: 18px;
  width: clamp(380px, 34vw, 540px);
  height: auto;
  opacity: 0.78;
  pointer-events: none;
  z-index: 1;
}

.auth-split-wave {
  position: absolute;
  top: 0;
  right: -2px;
  bottom: 0;
  width: clamp(160px, 14vw, 250px);
  height: 100%;
  z-index: 4;
  pointer-events: none;
}

.auth-bottom-hill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100%;
  height: clamp(92px, 11.5vh, 136px);
  z-index: 5;
  pointer-events: none;
}

.auth-hero-content {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  width: 100%;
  max-width: 880px;
  gap: clamp(24px, 3.2vh, 44px);
}

.auth-hero-top {
  display: flex;
  flex-direction: column;
}

.auth-brand-row {
  display: inline-flex;
  align-items: center;
  gap: 15px;
}

.auth-brand-badge {
  width: clamp(48px, 3.6vw, 58px);
  height: clamp(48px, 3.6vw, 58px);
  border-radius: 15px;
  background: #ffffff;
  color: #08684a;
  display: grid;
  place-items: center;
  box-shadow: 0 10px 26px rgba(3, 36, 26, 0.26);
  overflow: hidden;
  flex-shrink: 0;
}

.auth-brand-badge.has-custom {
  padding: 5px;
}

.auth-brand-badge.has-custom img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
}

.auth-brand-text {
  font-size: clamp(24px, 1.8vw, 30px);
  font-weight: 800;
  letter-spacing: -0.025em;
  color: #ffffff;
}

.auth-copy-block {
  margin-top: clamp(26px, 4.2vh, 48px);
}

.auth-headline {
  margin: 0;
  font-size: clamp(36px, 3.5vw, 56px);
  font-weight: 800;
  line-height: 1.14;
  letter-spacing: -0.032em;
  color: #ffffff;
  text-shadow: 0 3px 18px rgba(3, 35, 25, 0.22);
}

.auth-hl {
  color: #6ee7b7;
}

.auth-subcopy {
  margin: clamp(14px, 2vh, 22px) 0 0;
  font-size: clamp(15.5px, 1.15vw, 19px);
  line-height: 1.6;
  color: rgba(236, 253, 245, 0.9);
  max-width: 660px;
}

.auth-feature-pills {
  display: flex;
  flex-wrap: wrap;
  gap: clamp(12px, 1.2vw, 18px);
  margin-top: clamp(22px, 3vh, 34px);
}

.auth-pill {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 12px 22px 12px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(10px);
}

.auth-pill-ico {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  color: #a7f3d0;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.auth-pill-txt {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.auth-pill-txt strong {
  font-size: clamp(13.5px, 0.95vw, 15.5px);
  font-weight: 700;
  color: #ffffff;
}

.auth-pill-txt small {
  font-size: clamp(12px, 0.85vw, 14px);
  color: rgba(220, 252, 231, 0.88);
}

.auth-showcase {
  position: relative;
  margin-top: auto;
  padding-bottom: clamp(18px, 2.6vh, 36px);
  display: flex;
  align-items: flex-end;
  user-select: none;
}

.auth-tablet {
  width: 100%;
  max-width: clamp(560px, 46vw, 760px);
  margin-left: clamp(54px, 5vw, 92px);
  border-radius: 24px 24px 14px 14px;
  padding: 6px;
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.96), rgba(209, 250, 229, 0.72));
  box-shadow:
    0 30px 60px rgba(3, 38, 28, 0.38),
    0 6px 18px rgba(3, 38, 28, 0.2);
  position: relative;
  z-index: 2;
}

.auth-tablet-screen {
  border-radius: 19px 19px 10px 10px;
  background: #f6faf8;
  display: grid;
  grid-template-columns: clamp(148px, 11.5vw, 184px) minmax(0, 1fr);
  overflow: hidden;
  min-height: clamp(320px, 40vh, 430px);
}

.tb-side {
  background: linear-gradient(180deg, #064e3b 0%, #053e2f 100%);
  padding: 18px 13px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: rgba(236, 253, 245, 0.8);
}

.tb-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 2px 6px 14px;
  font-size: 14.5px;
  font-weight: 800;
  color: #ffffff;
}

.tb-brand-ico {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.16);
  color: #a7f3d0;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.tb-nav {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 11px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 600;
}

.tb-nav.active {
  background: linear-gradient(90deg, #10b981 0%, #0d9468 100%);
  color: #ffffff;
  box-shadow: 0 6px 14px rgba(16, 185, 129, 0.34);
}

.tb-main {
  padding: 18px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: #0f291e;
}

.tb-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tb-title {
  font-size: 18px;
  font-weight: 800;
  color: #0c2b20;
}

.tb-top-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tb-bell {
  position: relative;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid #e2ece7;
  color: #4b6358;
  display: grid;
  place-items: center;
}

.tb-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #ef4444;
}

.tb-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #0d8a60;
  color: #ffffff;
  font-size: 11px;
  font-weight: 800;
  display: grid;
  place-items: center;
}

.tb-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 11px;
}

.tb-kpi {
  background: #ffffff;
  border: 1px solid #e4efe9;
  border-radius: 12px;
  padding: 11px 12px;
}

.tb-kpi-top {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
}

.tb-kpi-ico {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: #eaf8f1;
  color: #0d8a60;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.tb-kpi-lbl {
  font-size: 11.5px;
  font-weight: 600;
  color: #5c7066;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tb-kpi-val {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.tb-kpi-val strong {
  font-size: clamp(18px, 1.4vw, 22px);
  font-weight: 800;
  color: #0d2b20;
  font-variant-numeric: tabular-nums;
}

.tb-up {
  font-size: 11.5px;
  font-weight: 700;
  color: #0d9468;
}

.tb-chart-card {
  background: #ffffff;
  border: 1px solid #e4efe9;
  border-radius: 13px;
  padding: 12px 14px 10px;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.tb-chart-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 700;
  color: #163327;
  margin-bottom: 8px;
}

.tb-chart-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: #eef8f3;
  color: #0d7a55;
  font-size: 11px;
  font-weight: 700;
}

.tb-chart-svg {
  width: 100%;
  height: clamp(92px, 11vh, 130px);
  display: block;
}

.auth-boxes-svg {
  position: absolute;
  left: -34px;
  bottom: 12px;
  width: clamp(168px, 14vw, 224px);
  height: auto;
  z-index: 4;
  filter: drop-shadow(0 16px 24px rgba(4, 34, 24, 0.34));
}

.auth-form-side {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: clamp(28px, 3.6vw, 56px);
  z-index: 6;
  overflow: hidden;
}

.auth-dots-grid {
  position: absolute;
  top: 32px;
  right: 36px;
  display: grid;
  grid-template-columns: repeat(4, 9px);
  gap: 11px;
  pointer-events: none;
}

.auth-dots-grid span {
  width: 9px;
  height: 9px;
  border-radius: 2.5px;
  background: rgba(13, 122, 85, 0.16);
}

.auth-side-blob {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
}

.auth-side-blob.blob-top {
  width: 380px;
  height: 380px;
  top: -130px;
  right: -110px;
  background: radial-gradient(circle, rgba(167, 243, 208, 0.36) 0%, transparent 70%);
}

.auth-side-blob.blob-bot {
  width: 420px;
  height: 420px;
  bottom: -160px;
  left: -120px;
  background: radial-gradient(circle, rgba(167, 243, 208, 0.3) 0%, transparent 70%);
}

.auth-card {
  position: relative;
  z-index: 2;
  width: 100%;
  max-width: clamp(450px, 31vw, 540px);
  background: #ffffff;
  border: 1px solid rgba(212, 232, 222, 0.9);
  border-radius: 32px;
  padding: clamp(38px, 4.6vh, 54px) clamp(34px, 3vw, 48px) clamp(30px, 3.4vh, 40px);
  box-shadow:
    0 28px 68px rgba(8, 68, 48, 0.1),
    0 6px 20px rgba(8, 68, 48, 0.045);
}

.auth-card-header {
  text-align: center;
  margin-bottom: clamp(24px, 3vh, 34px);
}

.auth-card-brand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}

.auth-card-logo {
  width: 58px;
  height: 58px;
  border-radius: 16px;
  background: linear-gradient(145deg, #eaf9f2 0%, #d4f4e5 100%);
  border: 1.5px solid #b8ead3;
  color: #08684a;
  display: grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;
}

.auth-card-logo.has-custom {
  background: #ffffff;
  padding: 5px;
}

.auth-card-logo.has-custom img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
}

.auth-card-title {
  margin: 0;
  font-size: clamp(30px, 2.2vw, 36px);
  font-weight: 800;
  letter-spacing: -0.032em;
  color: #063d2d;
}

.auth-card-sub {
  margin: 8px 0 0;
  font-size: 16px;
  font-weight: 500;
  color: #5b7066;
}

.auth-card-divider {
  position: relative;
  height: 1.5px;
  margin: 22px auto 0;
  background: linear-gradient(90deg, transparent 0%, #cbe7d9 28%, #cbe7d9 72%, transparent 100%);
}

.auth-divider-dot {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #10b981;
  box-shadow: 0 0 0 5px #ffffff;
}

.auth-error-box {
  margin-bottom: 18px;
}

.auth-field {
  margin-bottom: 20px;
}

.auth-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 15px;
  font-weight: 700;
  color: #163327;
  margin-bottom: 9px;
}

.auth-input-wrap {
  position: relative;
}

.auth-input-ico {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
  color: #82968c;
  pointer-events: none;
}

.auth-input {
  width: 100%;
  height: 56px;
  padding: 0 16px 0 48px;
  border-radius: 14px;
  border: 1.5px solid #dfeae4;
  background: #f9fcfa;
  color: #0f291e;
  font-size: 15.5px;
  font-weight: 500;
  outline: none;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.auth-input.has-right {
  padding-right: 52px;
}

.auth-input::placeholder {
  color: #96a89f;
}

.auth-input:focus {
  background: #ffffff;
  border-color: #0d8a60;
  box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.13);
}

.auth-eye-btn {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border-radius: 9px;
  border: none;
  background: transparent;
  color: #6b8075;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.auth-eye-btn:hover {
  color: #08684a;
  background: #ecf8f2;
}

.auth-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 6px 0 24px;
}

.auth-remember {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 14.5px;
  font-weight: 600;
  color: #364d42;
  cursor: pointer;
  user-select: none;
}

.auth-checkbox {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1.5px solid #c4d5cd;
  background: #ffffff;
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.auth-checkbox.checked {
  background: linear-gradient(135deg, #109669, #065f46);
  border-color: #065f46;
}

.auth-forgot-link {
  border: none;
  background: none;
  padding: 0;
  font-size: 14.5px;
  font-weight: 700;
  color: #0d8a60;
  cursor: pointer;
}

.auth-forgot-link:hover {
  color: #065f46;
  text-decoration: underline;
}

.auth-forgot-box {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 12px 14px;
  margin-bottom: 20px;
  border-radius: 12px;
  background: #f0faf5;
  border: 1px solid #bfe5d3;
  font-size: 13px;
  color: #08543f;
  line-height: 1.5;
}

.auth-submit-btn {
  width: 100%;
  height: 56px;
  border: none;
  border-radius: 999px;
  background: linear-gradient(90deg, #109668 0%, #076b4c 58%, #044e39 100%);
  color: #ffffff;
  font-size: 16.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  box-shadow:
    0 14px 28px rgba(6, 95, 70, 0.3),
    inset 0 1px 0 rgba(255, 255, 255, 0.25);
  transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
}

.auth-submit-btn:hover:not(:disabled) {
  filter: brightness(1.05);
  transform: translateY(-1px);
  box-shadow:
    0 18px 34px rgba(6, 95, 70, 0.36),
    inset 0 1px 0 rgba(255, 255, 255, 0.3);
}

.auth-submit-btn:active:not(:disabled) {
  transform: translateY(0);
}

.auth-submit-btn:disabled {
  opacity: 0.68;
  cursor: not-allowed;
}

.auth-card-footer {
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid #edf4f0;
  text-align: center;
}

.auth-credit-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  color: #6b7f75;
  text-decoration: none;
  transition: color 0.15s ease;
}

.auth-credit-link:hover {
  color: #08684a;
}

.auth-credit-ico {
  color: #0d9468;
}

@media (max-width: 1180px) {
  .auth-shell {
    grid-template-columns: 1.12fr 0.88fr;
  }

  .auth-hero {
    padding: 32px 86px 0 36px;
  }

  .auth-tablet {
    margin-left: 34px;
  }
}

@media (max-width: 980px) {
  .auth-shell {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
    overflow-y: auto;
  }

  .auth-hero {
    padding: 26px 22px 48px;
  }

  .auth-split-wave,
  .auth-showcase,
  .auth-shelf-bg,
  .auth-dots-grid {
    display: none;
  }

  .auth-bottom-hill {
    height: 36px;
  }

  .auth-hero-content {
    max-width: 100%;
    gap: 16px;
  }

  .auth-copy-block {
    margin-top: 16px;
  }

  .auth-headline {
    font-size: 28px;
  }

  .auth-subcopy {
    font-size: 14px;
    margin-top: 10px;
  }

  .auth-feature-pills {
    margin-top: 16px;
    gap: 8px;
  }

  .auth-pill {
    padding: 8px 14px 8px 10px;
  }

  .auth-pill-ico {
    width: 32px;
    height: 32px;
  }

  .auth-form-side {
    padding: 0 16px 34px;
    margin-top: -22px;
  }

  .auth-card {
    max-width: 460px;
    padding: 30px 24px 24px;
    border-radius: 26px;
  }

  .auth-input,
  .auth-submit-btn {
    height: 50px;
  }
}
</style>
