<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { Boxes, Crown, Lock, LogIn, Mail, ShieldCheck } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'

const router = useRouter()
const { login } = useAuth()
const toast = useToast()

const email = ref('master@stokruang.id')
const password = ref('master123')
const submitting = ref(false)
const errorMsg = ref('')

async function handleSubmit() {
  errorMsg.value = ''
  submitting.value = true
  try {
    const user = await login(email.value, password.value)
    toast.success(`Selamat datang, ${user.name}!`)
    router.replace('/')
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses login.'
  } finally {
    submitting.value = false
  }
}

function selectPreset(role: 'master' | 'administrator') {
  errorMsg.value = ''
  if (role === 'master') {
    email.value = 'master@stokruang.id'
    password.value = 'master123'
  } else {
    email.value = 'admin@stokruang.id'
    password.value = 'admin123'
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card">
      <div class="auth-header">
        <div class="auth-logo">
          <Boxes :size="26" />
        </div>
        <h1 class="auth-title">Stokruang</h1>
        <p class="auth-sub">Sistem Inventori Gudang, Resep Atasan &amp; Pesanan (PO)</p>
      </div>

      <div class="role-presets">
        <button
          type="button"
          class="role-preset-btn"
          :class="{ active: email === 'master@stokruang.id' }"
          @click="selectPreset('master')"
        >
          <div class="role-preset-icon master"><Crown :size="16" /></div>
          <div class="role-preset-info">
            <div class="role-preset-title">Master (Atasan)</div>
            <div class="role-preset-desc">Buat Resep, Kelola Admin &amp; Audit</div>
          </div>
        </button>

        <button
          type="button"
          class="role-preset-btn"
          :class="{ active: email === 'admin@stokruang.id' }"
          @click="selectPreset('administrator')"
        >
          <div class="role-preset-icon admin"><ShieldCheck :size="16" /></div>
          <div class="role-preset-info">
            <div class="role-preset-title">Administrator</div>
            <div class="role-preset-desc">Operasional Stok, PO &amp; Opname</div>
          </div>
        </button>
      </div>

      <div v-if="errorMsg" class="alert alert-danger" style="margin-bottom: 14px">{{ errorMsg }}</div>

      <form @submit.prevent="handleSubmit">
        <div class="form-group">
          <label class="form-label">Email Akun</label>
          <div class="input-icon-wrap">
            <Mail :size="16" class="input-icon-left" />
            <input v-model="email" type="email" class="input input-with-icon" placeholder="nama@stokruang.id" required />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Kata Sandi</label>
          <div class="input-icon-wrap">
            <Lock :size="16" class="input-icon-left" />
            <input
              v-model="password"
              type="password"
              class="input input-with-icon"
              placeholder="Masukkan kata sandi"
              required
              minlength="6"
            />
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-lg" style="width: 100%; margin-top: 8px" :disabled="submitting">
          <LogIn :size="17" />
          {{ submitting ? 'Memverifikasi...' : 'Masuk ke Stokruang' }}
        </button>
      </form>

      <div class="auth-footnote">
        Pembuatan akun Administrator baru dilakukan melalui akun <strong>Master (Atasan)</strong> pada menu
        <strong>Pengaturan &rarr; Manajemen Akun</strong>.
      </div>
    </div>
  </div>
</template>
