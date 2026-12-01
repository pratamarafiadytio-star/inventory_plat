<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { Boxes, LogIn, UserPlus } from 'lucide-vue-next'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'

const router = useRouter()
const { login, register } = useAuth()
const toast = useToast()

const mode = ref<'login' | 'register'>('login')
const name = ref('')
const email = ref('admin@stokruang.id')
const password = ref('admin123')
const submitting = ref(false)
const errorMsg = ref('')

async function handleSubmit() {
  errorMsg.value = ''
  submitting.value = true
  try {
    if (mode.value === 'login') {
      await login(email.value, password.value)
      toast.success('Berhasil masuk ke Stokruang.')
    } else {
      await register(name.value, email.value, password.value)
      toast.success('Akun berhasil dibuat dan masuk otomatis.')
    }
    router.replace('/')
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'Gagal memproses autentikasi.'
  } finally {
    submitting.value = false
  }
}

function fillDemo() {
  mode.value = 'login'
  email.value = 'admin@stokruang.id'
  password.value = 'admin123'
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card">
      <div class="auth-header">
        <div class="auth-logo">
          <Boxes :size="24" />
        </div>
        <h1 class="auth-title">Stokruang</h1>
        <p class="auth-sub">Aplikasi Inventori Gudang &amp; Pesanan (PO)</p>
      </div>

      <div class="auth-tabs">
        <button type="button" class="auth-tab" :class="{ active: mode === 'login' }" @click="mode = 'login'">
          Masuk
        </button>
        <button type="button" class="auth-tab" :class="{ active: mode === 'register' }" @click="mode = 'register'">
          Daftar Petugas
        </button>
      </div>

      <div v-if="errorMsg" class="alert alert-danger">{{ errorMsg }}</div>

      <form @submit.prevent="handleSubmit">
        <div v-if="mode === 'register'" class="form-group">
          <label class="form-label">Nama Lengkap</label>
          <input v-model="name" type="text" class="input" placeholder="Contoh: Rizka Pratama" required />
        </div>

        <div class="form-group">
          <label class="form-label">Email</label>
          <input v-model="email" type="email" class="input" placeholder="nama@stokruang.id" required />
        </div>

        <div class="form-group">
          <label class="form-label">Kata Sandi</label>
          <input
            v-model="password"
            type="password"
            class="input"
            placeholder="Minimal 6 karakter"
            required
            minlength="6"
          />
        </div>

        <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 6px" :disabled="submitting">
          <LogIn v-if="mode === 'login'" :size="16" />
          <UserPlus v-else :size="16" />
          {{ submitting ? 'Memproses...' : mode === 'login' ? 'Masuk ke Aplikasi' : 'Buat Akun & Masuk' }}
        </button>
      </form>

      <div
        v-if="mode === 'login'"
        style="
          margin-top: 18px;
          padding-top: 14px;
          border-top: 1px solid var(--border);
          font-size: 12.5px;
          color: var(--text-muted);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        "
      >
        <span>Akun awal: <code>admin@stokruang.id</code> / <code>admin123</code></span>
        <button type="button" class="btn btn-ghost btn-sm" @click="fillDemo">Isi</button>
      </div>
    </div>
  </div>
</template>
