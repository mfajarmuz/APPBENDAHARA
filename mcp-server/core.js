/**
 * mcp-server/core.js
 * Engine Core MCP Server (Read, Audit, Report Export & Transaction Input) untuk BendaharaApp (Hermes AI Ready)
 */

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { generateOfficialPdfBuffer } = require('./pdfGenerator')

const SERVER_NAME = 'bendahara-mcp-server'
const SERVER_VERSION = '1.2.3'
const MCP_PROTOCOL_VERSION = '2025-03-26'

const BULAN_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]

const RAK_KEYS = [
  'rak_jan', 'rak_feb', 'rak_mar', 'rak_apr', 'rak_mei', 'rak_jun',
  'rak_jul', 'rak_agu', 'rak_sep', 'rak_okt', 'rak_nov', 'rak_des'
]

// ─── Env & Formatting Helpers ─────────────────────────────────────────────────

function loadEnvFallback() {
  const candidates = [
    path.join(__dirname, '.env'),
    path.join(__dirname, '..', '.env')
  ]
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue
    try {
      const dotenv = require('dotenv')
      dotenv.config({ path: envPath, quiet: true })
      return envPath
    } catch (_) {
      try {
        const content = fs.readFileSync(envPath, 'utf-8')
        for (const line of content.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (!trimmed || trimmed.startsWith('#')) continue
          const eqIdx = trimmed.indexOf('=')
          if (eqIdx === -1) continue
          const key = trimmed.slice(0, eqIdx).trim()
          let val = trimmed.slice(eqIdx + 1).trim()
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1)
          }
          if (!(key in process.env)) {
            process.env[key] = val
          }
        }
        return envPath
      } catch (__) { /* ignore */ }
    }
  }
  return null
}

loadEnvFallback()

function formatRupiah(amount) {
  const num = Number(amount) || 0
  const isNeg = num < 0
  const abs = Math.abs(Math.round(num))
  const formatted = new Intl.NumberFormat('id-ID').format(abs)
  return `${isNeg ? '-' : ''}Rp ${formatted}`
}

function persen(part, total) {
  if (!total || total <= 0) return 0
  return Math.round((Number(part || 0) / Number(total)) * 10000) / 100
}

function resolveBulanIndex(bulanInput) {
  if (bulanInput === undefined || bulanInput === null || bulanInput === '') {
    return new Date().getMonth() // 0-based
  }
  const asNum = Number(bulanInput)
  if (!Number.isNaN(asNum) && asNum >= 1 && asNum <= 12) {
    return Math.floor(asNum) - 1
  }
  const str = String(bulanInput).toLowerCase().trim()
  const idx = BULAN_NAMES.findIndex(b => b.toLowerCase().startsWith(str) || str.includes(b.toLowerCase()))
  return idx !== -1 ? idx : new Date().getMonth()
}

function getTargetTahun(args = {}) {
  if (args && args.tahun_anggaran !== undefined && args.tahun_anggaran !== null && args.tahun_anggaran !== '') {
    const parsed = Number(args.tahun_anggaran)
    if (!Number.isNaN(parsed) && parsed >= 2000) return parsed
  }
  const envYear = Number(process.env.DEFAULT_TAHUN_ANGGARAN)
  return !Number.isNaN(envYear) && envYear >= 2000 ? envYear : 2026
}

function getYearFromDate(tanggal) {
  if (!tanggal) return null
  const y = parseInt(String(tanggal).split('-')[0], 10)
  return Number.isNaN(y) ? null : y
}

function getMonthFromDate(tanggal) {
  if (!tanggal) return null
  const m = parseInt(String(tanggal).split('-')[1], 10)
  return Number.isNaN(m) ? null : m
}

function detectKategoriPajak(keterangan = '') {
  const k = String(keterangan || '').toLowerCase()
  if (k.includes('ppn')) return 'PPN'
  if (k.includes('pph 21') || k.includes('pph21') || k.includes('psl 21') || k.includes('pasal 21')) return 'PPh 21'
  if (k.includes('pph 22') || k.includes('pph22') || k.includes('psl 22') || k.includes('pasal 22')) return 'PPh 22'
  if (k.includes('pph 23') || k.includes('pph23') || k.includes('psl 23') || k.includes('pasal 23')) return 'PPh 23'
  if (k.includes('pasal 4') || k.includes('psl 4') || k.includes('4(2)') || k.includes('4 ayat 2') || k.includes('pph final')) return 'PPh Pasal 4 Ayat 2'
  return 'Lainnya'
}

function normalizeSnapshotData(rawData = {}) {
  const tables = rawData.tables || rawData
  const programs = Array.isArray(tables.program) ? tables.program : []
  const kegiatans = Array.isArray(tables.kegiatan) ? tables.kegiatan : []
  const rawSubKegiatans = Array.isArray(tables.sub_kegiatan) ? tables.sub_kegiatan : []
  const rawKodeRekenings = Array.isArray(tables.kode_rekening) ? tables.kode_rekening : []
  const rawKomponens = Array.isArray(tables.komponen_belanja) ? tables.komponen_belanja : []
  const rawPenerimaan = (Array.isArray(tables.penerimaan) ? tables.penerimaan : []).filter(r => !r.deleted_at)
  const rawPengeluaran = (Array.isArray(tables.pengeluaran) ? tables.pengeluaran : []).filter(r => !r.deleted_at)
  const rawRincian = Array.isArray(tables.pengeluaran_rincian) ? tables.pengeluaran_rincian : []
  const periodeKunci = Array.isArray(tables.periode_kunci) ? tables.periode_kunci : []

  let settings = {}
  if (tables.settings) {
    if (Array.isArray(tables.settings) && tables.settings.length > 0) {
      const globalRow = tables.settings.find(s => s.id === 'global') || tables.settings[0]
      settings = globalRow?.data || globalRow || {}
    } else if (typeof tables.settings === 'object') {
      settings = tables.settings.data || tables.settings
    }
  }

  const progMap = new Map(programs.map(p => [p.id, p]))
  const kegMap = new Map(kegiatans.map(k => [k.id, { ...k, program: k.program || progMap.get(k.program_id) || null }]))

  const kompByRek = new Map()
  for (const km of rawKomponens) {
    if (!kompByRek.has(km.kode_rekening_id)) kompByRek.set(km.kode_rekening_id, [])
    kompByRek.get(km.kode_rekening_id).push(km)
  }

  const rekBySk = new Map()
  for (const r of rawKodeRekenings) {
    const hydrated = {
      ...r,
      komponen_belanja: Array.isArray(r.komponen_belanja) ? r.komponen_belanja : (kompByRek.get(r.id) || [])
    }
    if (!rekBySk.has(r.sub_kegiatan_id)) rekBySk.set(r.sub_kegiatan_id, [])
    rekBySk.get(r.sub_kegiatan_id).push(hydrated)
  }

  const subKegiatan = rawSubKegiatans.map(sk => ({
    ...sk,
    kegiatan: sk.kegiatan || kegMap.get(sk.kegiatan_id) || null,
    kode_rekening: Array.isArray(sk.kode_rekening)
      ? sk.kode_rekening.map(r => ({
          ...r,
          komponen_belanja: Array.isArray(r.komponen_belanja) ? r.komponen_belanja : (kompByRek.get(r.id) || [])
        }))
      : (rekBySk.get(sk.id) || [])
  }))

  const rincianByPeng = new Map()
  for (const rc of rawRincian) {
    if (!rincianByPeng.has(rc.pengeluaran_id)) rincianByPeng.set(rc.pengeluaran_id, [])
    rincianByPeng.get(rc.pengeluaran_id).push(rc)
  }

  const pengeluaran = rawPengeluaran.map(p => ({
    ...p,
    pengeluaran_rincian: Array.isArray(p.pengeluaran_rincian) ? p.pengeluaran_rincian : (rincianByPeng.get(p.id) || [])
  }))

  return {
    program: programs,
    kegiatan: kegiatans,
    subKegiatan,
    penerimaan: rawPenerimaan,
    pengeluaran,
    periodeKunci,
    settings
  }
}

// ─── Read-Only Data Fetching (Supabase / Local Snapshot Fallback) ─────────────

async function fetchTablePostgrest(supabaseUrl, supabaseKey, table, queryStr = 'select=*') {
  const allRows = []
  let offset = 0
  const limit = 1000
  const baseUrl = supabaseUrl.replace(/\/$/, '')

  while (true) {
    const url = `${baseUrl}/rest/v1/${table}?${queryStr}`
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Range: `${offset}-${offset + limit - 1}`,
        Prefer: 'count=exact'
      }
    })
    if (!res.ok) {
      if (res.status === 404 || res.status === 400) break
      const errText = await res.text().catch(() => res.statusText)
      throw new Error(`Supabase PostgREST ${table} error (${res.status}): ${errText}`)
    }
    const batch = await res.json()
    if (!Array.isArray(batch) || batch.length === 0) break
    allRows.push(...batch)
    if (batch.length < limit) break
    offset += limit
  }
  return allRows
}

async function fetchFromSupabaseReadOnly() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseKey || supabaseUrl.includes('placeholder')) {
    throw new Error('Kredensial SUPABASE_URL dan SUPABASE_ANON_KEY belum dikonfigurasi.')
  }

  let supabaseClient = null
  try {
    const { createClient } = require('@supabase/supabase-js')
    supabaseClient = createClient(supabaseUrl, supabaseKey)
  } catch (_) {
    supabaseClient = null
  }

  const selectAllPaginated = async (table, orderCol = null, excludeSoftDeleted = false) => {
    if (!supabaseClient) {
      let q = 'select=*'
      if (excludeSoftDeleted) q += '&deleted_at=is.null'
      if (orderCol) q += `&order=${orderCol}.asc`
      return await fetchTablePostgrest(supabaseUrl, supabaseKey, table, q)
    }

    const rows = []
    let from = 0
    const pageSize = 1000
    while (true) {
      let query = supabaseClient.from(table).select('*').range(from, from + pageSize - 1)
      if (excludeSoftDeleted) query = query.is('deleted_at', null)
      if (orderCol) query = query.order(orderCol, { ascending: true })
      const { data, error } = await query
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205' || (error.message && error.message.includes('does not exist'))) {
          return []
        }
        throw new Error(`Gagal membaca tabel ${table}: ${error.message}`)
      }
      if (!data || data.length === 0) break
      rows.push(...data)
      if (data.length < pageSize) break
      from += pageSize
    }
    return rows
  }

  const [
    program,
    kegiatan,
    sub_kegiatan,
    kode_rekening,
    komponen_belanja,
    penerimaan,
    pengeluaran,
    pengeluaran_rincian,
    periode_kunci,
    settingsRows
  ] = await Promise.all([
    selectAllPaginated('program', 'kode'),
    selectAllPaginated('kegiatan', 'kode'),
    selectAllPaginated('sub_kegiatan', 'kode'),
    selectAllPaginated('kode_rekening', 'kode'),
    selectAllPaginated('komponen_belanja', 'kode').catch(() => []),
    selectAllPaginated('penerimaan', 'tanggal', true),
    selectAllPaginated('pengeluaran', 'tanggal', true),
    selectAllPaginated('pengeluaran_rincian', null),
    selectAllPaginated('periode_kunci', 'tahun').catch(() => []),
    selectAllPaginated('settings', null).catch(() => [])
  ])

  return normalizeSnapshotData({
    program,
    kegiatan,
    sub_kegiatan,
    kode_rekening,
    komponen_belanja,
    penerimaan,
    pengeluaran,
    pengeluaran_rincian,
    periode_kunci,
    settings: settingsRows
  })
}

function loadXlsx() {
  try {
    return require('xlsx')
  } catch (_) {
    try {
      return require(path.join(__dirname, '..', 'node_modules', 'xlsx'))
    } catch (__) {
      throw new Error('Modul "xlsx" tidak ditemukan. Jalankan npm install di root atau mcp-server/.')
    }
  }
}

async function insertRowsToDatabase(table, rows, customProvider = null) {
  const payload = Array.isArray(rows) ? rows : [rows]
  if (payload.length === 0) return []

  if (customProvider && typeof customProvider === 'object' && typeof customProvider.onInsert === 'function') {
    return await customProvider.onInsert(table, payload)
  }

  if (typeof customProvider === 'function' && typeof customProvider.onInsert === 'function') {
    return await customProvider.onInsert(table, payload)
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseKey || supabaseUrl.includes('placeholder')) {
    throw new Error('Kredensial SUPABASE_URL dan SUPABASE_ANON_KEY belum dikonfigurasi untuk menulis transaksi.')
  }

  let supabaseClient = null
  try {
    const { createClient } = require('@supabase/supabase-js')
    supabaseClient = createClient(supabaseUrl, supabaseKey)
  } catch (_) {
    supabaseClient = null
  }

  if (supabaseClient) {
    const { data, error } = await supabaseClient.from(table).insert(payload).select()
    if (error) throw new Error(`Gagal menyimpan ke tabel ${table}: ${error.message}`)
    return data || []
  }

  const baseUrl = supabaseUrl.replace(/\/$/, '')
  const res = await fetch(`${baseUrl}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(payload)
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`Supabase insert ${table} error (${res.status}): ${errText}`)
  }
  return await res.json()
}

function validateAndCheckTanggal(tanggal, periodeKunci = [], expectedYear = null) {
  if (!tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal).trim())) {
    throw new Error('Format "tanggal" harus YYYY-MM-DD (contoh: 2026-11-16).')
  }
  const d = new Date(`${tanggal}T00:00:00`)
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Tanggal "${tanggal}" tidak valid.`)
  }
  const y = parseInt(tanggal.slice(0, 4), 10)
  const m = parseInt(tanggal.slice(5, 7), 10)
  if (expectedYear && y !== expectedYear) {
    throw new Error(`Tanggal transaksi (${tanggal}) tidak sesuai dengan tahun_anggaran (${expectedYear}).`)
  }
  const isLocked = (periodeKunci || []).some(pk => Number(pk.tahun) === y && Number(pk.bulan) === m)
  if (isLocked) {
    const bulanNama = BULAN_NAMES[m - 1] || m
    throw new Error(`Transaksi ditolak: Periode BKU bulan ${bulanNama} ${y} sudah dikunci (locked).`)
  }
  return { tahun: y, bulan: m }
}

function resolveSubKegiatanAndRekening(scoped, args = {}, requireRekening = false) {
  const { subKegiatan } = scoped
  const { sub_kegiatan_id, sub_kegiatan_kode, kode_rekening_id, kode_rekening_kode } = args

  let matchedSk = null
  if (sub_kegiatan_id) {
    matchedSk = subKegiatan.find(s => String(s.id) === String(sub_kegiatan_id))
    if (!matchedSk) throw new Error(`Sub Kegiatan dengan id "${sub_kegiatan_id}" tidak ditemukan pada TA ${scoped.tahunAnggaran}.`)
  } else if (sub_kegiatan_kode) {
    const kw = String(sub_kegiatan_kode).toLowerCase().trim()
    matchedSk = subKegiatan.find(s =>
      (s.kode || '').toLowerCase() === kw ||
      (s.kode || '').toLowerCase().includes(kw) ||
      (s.nama || '').toLowerCase().includes(kw)
    )
    if (!matchedSk) throw new Error(`Sub Kegiatan dengan kode/nama "${sub_kegiatan_kode}" tidak ditemukan pada TA ${scoped.tahunAnggaran}.`)
  }

  let matchedRek = null
  if (kode_rekening_id || kode_rekening_kode) {
    const candidateSks = matchedSk ? [matchedSk] : subKegiatan
    for (const sk of candidateSks) {
      const reks = sk.kode_rekening || []
      if (kode_rekening_id) {
        matchedRek = reks.find(r => String(r.id) === String(kode_rekening_id))
      } else if (kode_rekening_kode) {
        const kw = String(kode_rekening_kode).toLowerCase().trim()
        matchedRek = reks.find(r =>
          (r.kode || '').toLowerCase() === kw ||
          (r.kode || '').toLowerCase().includes(kw) ||
          (r.uraian || '').toLowerCase().includes(kw)
        )
      }
      if (matchedRek) {
        matchedSk = sk
        break
      }
    }
    if (!matchedRek) {
      throw new Error(`Kode Rekening "${kode_rekening_id || kode_rekening_kode}" tidak ditemukan pada TA ${scoped.tahunAnggaran}.`)
    }
  } else if (requireRekening) {
    throw new Error('Parameter "kode_rekening_id" atau "kode_rekening_kode" wajib diisi untuk transaksi ini.')
  }

  return { subKegiatan: matchedSk, kodeRekening: matchedRek }
}

async function resolveDataset(customProvider = null) {
  if (typeof customProvider === 'function') {
    const raw = await customProvider()
    return raw.subKegiatan ? raw : normalizeSnapshotData(raw)
  }
  if (customProvider && typeof customProvider === 'object') {
    if (typeof customProvider.getData === 'function') {
      const raw = await customProvider.getData()
      return raw.subKegiatan ? raw : normalizeSnapshotData(raw)
    }
    return customProvider.subKegiatan ? customProvider : normalizeSnapshotData(customProvider)
  }

  const snapshotCandidates = [
    process.env.MCP_SNAPSHOT_PATH,
    path.join(__dirname, '..', 'backups', 'backup_bendahara_latest.json')
  ].filter(Boolean)

  try {
    return await fetchFromSupabaseReadOnly()
  } catch (supabaseErr) {
    for (const snapPath of snapshotCandidates) {
      if (fs.existsSync(snapPath)) {
        const parsed = JSON.parse(fs.readFileSync(snapPath, 'utf-8'))
        const normalized = normalizeSnapshotData(parsed)
        normalized._source = `snapshot:${path.basename(snapPath)}`
        normalized._warning = `Menggunakan snapshot lokal karena Supabase tidak terjangkau (${supabaseErr.message})`
        return normalized
      }
    }
    throw supabaseErr
  }
}

function scopeByYear(dataset, targetTahun) {
  const subKegiatan = (dataset.subKegiatan || []).filter(sk => (Number(sk.tahun_anggaran) || 2026) === targetTahun)
  const pengeluaran = (dataset.pengeluaran || []).filter(p => !p.deleted_at && getYearFromDate(p.tanggal) === targetTahun)
  const penerimaan = (dataset.penerimaan || []).filter(p => !p.deleted_at && getYearFromDate(p.tanggal) === targetTahun)
  const periodeKunci = (dataset.periodeKunci || []).filter(pk => Number(pk.tahun) === targetTahun)

  return {
    tahunAnggaran: targetTahun,
    subKegiatan,
    pengeluaran,
    penerimaan,
    periodeKunci,
    settings: dataset.settings || {}
  }
}

// ─── 10 Read-Only & Audit Tool Implementations ────────────────────────────────

function computeRingkasanBku(scoped) {
  const { tahunAnggaran, subKegiatan, pengeluaran, penerimaan, settings } = scoped

  const totalPagu = subKegiatan.reduce((acc, sk) => {
    return acc + (sk.kode_rekening || []).reduce((s, r) => s + Number(r.pagu_anggaran || 0), 0)
  }, 0)

  const pengeluaranNonPajak = pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')
  const realisasiBelanja = pengeluaranNonPajak.reduce((sum, p) => sum + Number(p.jumlah || 0), 0)
  const sisaPagu = totalPagu - realisasiBelanja
  const persenSerapan = persen(realisasiBelanja, totalPagu)

  const penerimaanUPGU = penerimaan
    .filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS' && p.jenis !== 'LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const penerimaanLS = penerimaan
    .filter(p => p.jenis === 'LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const totalPenerimaanBelanja = penerimaanUPGU + penerimaanLS

  const pengeluaranGU = pengeluaran
    .filter(p => ['GU', 'UP', 'TU', 'KKPD'].includes(p.jenis))
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const pengeluaranLS = pengeluaran
    .filter(p => p.jenis === 'LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)

  const saldoKasBendahara = penerimaanUPGU - pengeluaranGU

  const penerimaanPajak = penerimaan
    .filter(p => p.jenis === 'Pajak' || p.jenis === 'Pajak LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const pengeluaranPajak = pengeluaran
    .filter(p => p.jenis === 'Pajak' || p.jenis === 'Pajak LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const sisaPajakBelumSetor = penerimaanPajak - pengeluaranPajak

  const data = {
    tahun_anggaran: tahunAnggaran,
    unit_kerja: settings.unit_kerja || 'Unit Kerja',
    pagu_dpa: totalPagu,
    pagu_dpa_rp: formatRupiah(totalPagu),
    realisasi_belanja: realisasiBelanja,
    realisasi_belanja_rp: formatRupiah(realisasiBelanja),
    sisa_pagu: sisaPagu,
    sisa_pagu_rp: formatRupiah(sisaPagu),
    persen_serapan: persenSerapan,
    penerimaan_up_gu_tu: penerimaanUPGU,
    penerimaan_up_gu_tu_rp: formatRupiah(penerimaanUPGU),
    penerimaan_ls: penerimaanLS,
    penerimaan_ls_rp: formatRupiah(penerimaanLS),
    total_penerimaan_belanja: totalPenerimaanBelanja,
    total_penerimaan_belanja_rp: formatRupiah(totalPenerimaanBelanja),
    pengeluaran_gu_up_tu: pengeluaranGU,
    pengeluaran_gu_up_tu_rp: formatRupiah(pengeluaranGU),
    pengeluaran_ls: pengeluaranLS,
    pengeluaran_ls_rp: formatRupiah(pengeluaranLS),
    saldo_kas_bendahara: saldoKasBendahara,
    saldo_kas_bendahara_rp: formatRupiah(saldoKasBendahara),
    penerimaan_pajak: penerimaanPajak,
    penerimaan_pajak_rp: formatRupiah(penerimaanPajak),
    setoran_pajak: pengeluaranPajak,
    setoran_pajak_rp: formatRupiah(pengeluaranPajak),
    sisa_pajak_belum_setor: sisaPajakBelumSetor,
    sisa_pajak_belum_setor_rp: formatRupiah(sisaPajakBelumSetor),
    jumlah_sub_kegiatan: subKegiatan.length,
    jumlah_transaksi_pengeluaran: pengeluaranNonPajak.length
  }

  const markdown = [
    `### Ringkasan BKU & Posisi Kas (TA ${tahunAnggaran}) - ${data.unit_kerja}`,
    `- **Pagu DPA Total**: ${data.pagu_dpa_rp}`,
    `- **Realisasi Belanja**: ${data.realisasi_belanja_rp} (${data.persen_serapan}%)`,
    `- **Sisa Pagu DPA**: ${data.sisa_pagu_rp}`,
    `- **Saldo Kas Bendahara (UP/GU/TU)**: ${data.saldo_kas_bendahara_rp}`,
    `- **Rincian Penerimaan**: UP/GU/TU = ${data.penerimaan_up_gu_tu_rp} | LS = ${data.penerimaan_ls_rp}`,
    `- **Rincian Pengeluaran**: GU/UP/TU/KKPD = ${data.pengeluaran_gu_up_tu_rp} | LS = ${data.pengeluaran_ls_rp}`,
    `- **Posisi Pajak (Pajak & Pajak LS)**: Pungut = ${data.penerimaan_pajak_rp} | Setor = ${data.setoran_pajak_rp} | Sisa Belum Setor = ${data.sisa_pajak_belum_setor_rp}`
  ].join('\n')

  return { data, markdown }
}

function computePaguDanRealisasi(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, pengeluaran } = scoped
  const skKw = (args.sub_kegiatan_keyword || '').toLowerCase().trim()
  const rekKw = (args.kode_rekening || '').toLowerCase().trim()
  const includeKomponen = Boolean(args.include_komponen)

  const pengeluaranNonPajak = pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')

  let filteredSk = subKegiatan
  if (skKw) {
    filteredSk = filteredSk.filter(sk =>
      (sk.nama || '').toLowerCase().includes(skKw) ||
      (sk.kode || '').toLowerCase().includes(skKw)
    )
  }

  const items = filteredSk.map(sk => {
    let rekenings = sk.kode_rekening || []
    if (rekKw) {
      rekenings = rekenings.filter(r =>
        (r.kode || '').toLowerCase().includes(rekKw) ||
        (r.uraian || '').toLowerCase().includes(rekKw)
      )
    }

    const mappedRek = rekenings.map(r => {
      const realisasi = pengeluaranNonPajak
        .filter(p => p.kode_rekening_id === r.id)
        .reduce((s, p) => s + Number(p.jumlah || 0), 0)
      const pagu = Number(r.pagu_anggaran || 0)
      const sisa = pagu - realisasi
      const entry = {
        id: r.id,
        kode: r.kode,
        uraian: r.uraian,
        pagu,
        pagu_rp: formatRupiah(pagu),
        realisasi,
        realisasi_rp: formatRupiah(realisasi),
        sisa,
        sisa_rp: formatRupiah(sisa),
        persen_serapan: persen(realisasi, pagu)
      }
      if (includeKomponen) {
        entry.komponen_belanja = (r.komponen_belanja || []).map(km => ({
          id: km.id,
          kode: km.kode || '',
          nama: km.nama || '',
          spesifikasi: km.spesifikasi || '',
          volume: Number(km.volume || 0),
          satuan: km.satuan || '',
          harga_satuan: Number(km.harga_satuan || 0),
          total: Number(km.total || (Number(km.volume || 0) * Number(km.harga_satuan || 0)))
        }))
      }
      return entry
    })

    const totalPaguSk = mappedRek.reduce((s, r) => s + r.pagu, 0)
    const totalRealSk = mappedRek.reduce((s, r) => s + r.realisasi, 0)
    const totalSisaSk = totalPaguSk - totalRealSk

    return {
      id: sk.id,
      kode: sk.kode,
      nama: sk.nama,
      program: sk.kegiatan?.program?.nama || '-',
      kegiatan: sk.kegiatan?.nama || '-',
      pagu: totalPaguSk,
      pagu_rp: formatRupiah(totalPaguSk),
      realisasi: totalRealSk,
      realisasi_rp: formatRupiah(totalRealSk),
      sisa: totalSisaSk,
      sisa_rp: formatRupiah(totalSisaSk),
      persen_serapan: persen(totalRealSk, totalPaguSk),
      kode_rekening: mappedRek
    }
  }).filter(sk => !rekKw || sk.kode_rekening.length > 0)

  const lines = [`### Pagu DPA & Realisasi Belanja (TA ${tahunAnggaran})`, '']
  if (items.length === 0) {
    lines.push('Tidak ditemukan Sub Kegiatan / Kode Rekening yang sesuai filter.')
  } else {
    items.forEach(sk => {
      lines.push(`#### ${sk.kode} - ${sk.nama}`)
      lines.push(`Pagu: **${sk.pagu_rp}** | Realisasi: **${sk.realisasi_rp}** (${sk.persen_serapan}%) | Sisa: **${sk.sisa_rp}**`)
      if (sk.kode_rekening.length > 0) {
        lines.push('')
        lines.push('| Kode Rekening | Uraian | Pagu | Realisasi | Sisa | % |')
        lines.push('| :--- | :--- | ---: | ---: | ---: | ---: |')
        sk.kode_rekening.forEach(r => {
          lines.push(`| ${r.kode} | ${r.uraian} | ${r.pagu_rp} | ${r.realisasi_rp} | ${r.sisa_rp} | ${r.persen_serapan}% |`)
        })
      }
      lines.push('')
    })
  }

  return {
    data: { tahun_anggaran: tahunAnggaran, jumlah_sub_kegiatan: items.length, items },
    markdown: lines.join('\n').trim()
  }
}

function computeRakBulanan(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, pengeluaran } = scoped
  const targetIdx = resolveBulanIndex(args.bulan)
  const targetBulanNum = targetIdx + 1
  const targetBulanNama = BULAN_NAMES[targetIdx]
  const skKw = (args.sub_kegiatan_keyword || '').toLowerCase().trim()

  const filteredSk = skKw
    ? subKegiatan.filter(sk => (sk.nama || '').toLowerCase().includes(skKw) || (sk.kode || '').toLowerCase().includes(skKw))
    : subKegiatan

  const pengeluaranNonPajak = pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')

  const rincianPerSubKegiatan = filteredSk.map(sk => {
    const rekenings = sk.kode_rekening || []
    let rakBulanIni = 0
    let rakAkumulatif = 0
    for (const r of rekenings) {
      rakBulanIni += Number(r[RAK_KEYS[targetIdx]] || 0)
      for (let i = 0; i <= targetIdx; i++) {
        rakAkumulatif += Number(r[RAK_KEYS[i]] || 0)
      }
    }

    const realisasiSdBulan = pengeluaranNonPajak
      .filter(p => {
        const m = getMonthFromDate(p.tanggal)
        return p.sub_kegiatan_id === sk.id && m !== null && m <= targetBulanNum
      })
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)

    const realisasiBulanIni = pengeluaranNonPajak
      .filter(p => {
        const m = getMonthFromDate(p.tanggal)
        return p.sub_kegiatan_id === sk.id && m === targetBulanNum
      })
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)

    const selisihRak = rakAkumulatif - realisasiSdBulan
    return {
      kode: sk.kode,
      nama: sk.nama,
      rak_bulan_ini: rakBulanIni,
      rak_akumulatif_sd_bulan: rakAkumulatif,
      rak_akumulatif_rp: formatRupiah(rakAkumulatif),
      realisasi_bulan_ini: realisasiBulanIni,
      realisasi_sd_bulan: realisasiSdBulan,
      realisasi_sd_bulan_rp: formatRupiah(realisasiSdBulan),
      selisih_rak: selisihRak,
      selisih_rak_rp: formatRupiah(selisihRak),
      status: selisihRak >= 0 ? 'AMAN' : 'MELEBIHI_RAK'
    }
  })

  const totalRakBulanIni = rincianPerSubKegiatan.reduce((s, x) => s + x.rak_bulan_ini, 0)
  const totalRakAkumulatif = rincianPerSubKegiatan.reduce((s, x) => s + x.rak_akumulatif_sd_bulan, 0)
  const totalRealisasiSdBulan = rincianPerSubKegiatan.reduce((s, x) => s + x.realisasi_sd_bulan, 0)
  const totalSelisih = totalRakAkumulatif - totalRealisasiSdBulan
  const statusGlobal = totalSelisih >= 0 ? 'AMAN' : 'MELEBIHI_RAK'

  const lines = [
    `### Monitoring Rencana Anggaran Kas (RAK) s.d ${targetBulanNama} ${tahunAnggaran}`,
    `- **RAK Khusus Bulan ${targetBulanNama}**: ${formatRupiah(totalRakBulanIni)}`,
    `- **RAK Akumulatif (Jan - ${targetBulanNama})**: ${formatRupiah(totalRakAkumulatif)}`,
    `- **Realisasi Belanja s.d ${targetBulanNama}**: ${formatRupiah(totalRealisasiSdBulan)} (${persen(totalRealisasiSdBulan, totalRakAkumulatif)}%)`,
    `- **Sisa Ruang RAK**: **${formatRupiah(totalSelisih)}** (${statusGlobal})`,
    '',
    '| Sub Kegiatan | RAK Akumulatif | Realisasi s.d Bulan | Sisa RAK | Status |',
    '| :--- | ---: | ---: | ---: | :---: |'
  ]
  rincianPerSubKegiatan.forEach(item => {
    lines.push(`| ${item.kode} ${item.nama} | ${item.rak_akumulatif_rp} | ${item.realisasi_sd_bulan_rp} | ${item.selisih_rak_rp} | ${item.status} |`)
  })

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      bulan: targetBulanNama,
      bulan_angka: targetBulanNum,
      total_rak_bulan_ini: totalRakBulanIni,
      total_rak_akumulatif: totalRakAkumulatif,
      total_realisasi_sd_bulan: totalRealisasiSdBulan,
      selisih_rak: totalSelisih,
      status: statusGlobal,
      rincian_sub_kegiatan: rincianPerSubKegiatan
    },
    markdown: lines.join('\n')
  }
}

function searchPengeluaran(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, pengeluaran } = scoped
  const keyword = (args.keyword || '').toLowerCase().trim()
  const filterBulan = args.bulan ? Number(args.bulan) : null
  const filterJenis = (args.jenis || '').toLowerCase().trim()
  const filterSkId = args.sub_kegiatan_id ? String(args.sub_kegiatan_id) : null
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)

  const skMap = new Map(subKegiatan.map(s => [s.id, s]))
  const rekMap = new Map()
  for (const sk of subKegiatan) {
    for (const r of (sk.kode_rekening || [])) {
      rekMap.set(r.id, r)
    }
  }

  const matched = pengeluaran
    .filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')
    .filter(p => {
      if (filterBulan && getMonthFromDate(p.tanggal) !== filterBulan) return false
      if (filterJenis && (p.jenis || '').toLowerCase() !== filterJenis) return false
      if (filterSkId && String(p.sub_kegiatan_id) !== filterSkId) return false
      if (!keyword) return true

      const sk = skMap.get(p.sub_kegiatan_id)
      const rek = rekMap.get(p.kode_rekening_id)
      const rincianText = (p.pengeluaran_rincian || []).map(r => r.uraian || '').join(' ')
      const haystack = [
        p.keterangan,
        p.penerima,
        p.no_bukti,
        p.nomor_ls,
        rincianText,
        sk?.nama,
        sk?.kode,
        rek?.uraian,
        rek?.kode
      ].filter(Boolean).join(' ').toLowerCase()
      return haystack.includes(keyword)
    })

  const totalNominal = matched.reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const items = matched.slice(0, limit).map(p => {
    const sk = skMap.get(p.sub_kegiatan_id)
    const rek = rekMap.get(p.kode_rekening_id)
    const rincianList = (p.pengeluaran_rincian || []).map(r => `${r.uraian}${r.volume ? ` (${r.volume})` : ''}`)
    return {
      id: p.id,
      tanggal: p.tanggal,
      jenis: p.jenis || 'GU',
      no_bukti: p.no_bukti || p.nomor_ls || '-',
      keterangan: p.keterangan || '-',
      penerima: p.penerima || '-',
      rincian_uraian: rincianList.join(', '),
      jumlah: Number(p.jumlah || 0),
      jumlah_rp: formatRupiah(p.jumlah || 0),
      sub_kegiatan: sk ? `${sk.kode} - ${sk.nama}` : '-',
      kode_rekening: rek ? `${rek.kode} - ${rek.uraian}` : '-'
    }
  })

  const lines = [
    `### Hasil Pencarian Pengeluaran (TA ${tahunAnggaran})${keyword ? ` — Kata Kunci: "${args.keyword}"` : ''}`,
    `Ditemukan **${matched.length} transaksi** (ditampilkan ${items.length}) dengan total nominal **${formatRupiah(totalNominal)}**.`,
    ''
  ]
  if (items.length > 0) {
    lines.push('| Tanggal | Jenis | No. Bukti | Uraian / Rincian | Kode Rekening | Nominal |')
    lines.push('| :--- | :---: | :--- | :--- | :--- | ---: |')
    items.forEach(it => {
      const uraian = it.rincian_uraian ? `${it.keterangan} (${it.rincian_uraian})` : it.keterangan
      lines.push(`| ${it.tanggal} | ${it.jenis} | ${it.no_bukti} | ${uraian} | ${it.kode_rekening} | ${it.jumlah_rp} |`)
    })
  }

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      keyword: args.keyword || '',
      total_transaksi: matched.length,
      total_nominal: totalNominal,
      total_nominal_rp: formatRupiah(totalNominal),
      transaksi: items
    },
    markdown: lines.join('\n')
  }
}

function getRincianItemBelanja(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, pengeluaran } = scoped
  const keyword = (args.keyword || '').toLowerCase().trim()
  const filterSkId = args.sub_kegiatan_id ? String(args.sub_kegiatan_id) : null
  const filterRekId = args.kode_rekening_id ? String(args.kode_rekening_id) : null
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)

  const skMap = new Map(subKegiatan.map(s => [s.id, s]))
  const rekMap = new Map()
  for (const sk of subKegiatan) {
    for (const r of (sk.kode_rekening || [])) rekMap.set(r.id, r)
  }

  const allItems = []
  for (const p of pengeluaran) {
    if (p.jenis === 'Pajak' || p.jenis === 'Pajak LS') continue
    if (filterSkId && String(p.sub_kegiatan_id) !== filterSkId) continue
    if (filterRekId && String(p.kode_rekening_id) !== filterRekId) continue

    const sk = skMap.get(p.sub_kegiatan_id)
    const rek = rekMap.get(p.kode_rekening_id)
    const rincian = Array.isArray(p.pengeluaran_rincian) && p.pengeluaran_rincian.length > 0
      ? p.pengeluaran_rincian
      : [{ uraian: p.keterangan || 'Pengeluaran', volume: 1, satuan: 'Paket', harga_satuan: p.jumlah || 0, total: p.jumlah || 0 }]

    for (const item of rincian) {
      const hay = [item.uraian, p.keterangan, rek?.uraian, sk?.nama].filter(Boolean).join(' ').toLowerCase()
      if (keyword && !hay.includes(keyword)) continue
      const totalItem = Number(item.total || item.jumlah || (Number(item.volume || 1) * Number(item.harga_satuan || 0)))
      allItems.push({
        pengeluaran_id: p.id,
        tanggal: p.tanggal,
        no_bukti: p.no_bukti || p.nomor_ls || '-',
        uraian_item: item.uraian || '-',
        volume: Number(item.volume || 1),
        satuan: item.satuan || '-',
        harga_satuan: Number(item.harga_satuan || 0),
        harga_satuan_rp: formatRupiah(item.harga_satuan || 0),
        total_nominal: totalItem,
        total_nominal_rp: formatRupiah(totalItem),
        kode_rekening: rek ? `${rek.kode} - ${rek.uraian}` : '-',
        sub_kegiatan: sk ? sk.nama : '-'
      })
    }
  }

  const totalNominal = allItems.reduce((s, it) => s + it.total_nominal, 0)
  const sliced = allItems.slice(0, limit)

  const lines = [
    `### Rincian Item Belanja Detail (TA ${tahunAnggaran})${keyword ? ` — "${args.keyword}"` : ''}`,
    `Total **${allItems.length} item** (ditampilkan ${sliced.length}) senilai **${formatRupiah(totalNominal)}**.`,
    ''
  ]
  if (sliced.length > 0) {
    lines.push('| Tanggal | Uraian Item | Vol | Harga Satuan | Total | Kode Rekening | No. Bukti |')
    lines.push('| :--- | :--- | :--- | ---: | ---: | :--- | :--- |')
    sliced.forEach(it => {
      lines.push(`| ${it.tanggal} | ${it.uraian_item} | ${it.volume} ${it.satuan} | ${it.harga_satuan_rp} | ${it.total_nominal_rp} | ${it.kode_rekening} | ${it.no_bukti} |`)
    })
  }

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      total_item: allItems.length,
      total_nominal: totalNominal,
      total_nominal_rp: formatRupiah(totalNominal),
      items: sliced
    },
    markdown: lines.join('\n')
  }
}

function searchPenerimaan(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, penerimaan } = scoped
  const keyword = (args.keyword || '').toLowerCase().trim()
  const filterBulan = args.bulan ? Number(args.bulan) : null
  const filterJenis = (args.jenis || '').toLowerCase().trim()
  const includePajak = args.include_pajak !== undefined ? Boolean(args.include_pajak) : true
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)

  const skMap = new Map(subKegiatan.map(s => [s.id, s]))

  const matched = penerimaan.filter(p => {
    const isTax = p.jenis === 'Pajak' || p.jenis === 'Pajak LS'
    if (!includePajak && isTax) return false
    if (filterBulan && getMonthFromDate(p.tanggal) !== filterBulan) return false
    if (filterJenis && (p.jenis || '').toLowerCase() !== filterJenis) return false
    if (!keyword) return true

    const sk = skMap.get(p.sub_kegiatan_id)
    const hay = [p.keterangan, p.no_sp2d, p.nomor_ls, p.jenis, sk?.nama].filter(Boolean).join(' ').toLowerCase()
    return hay.includes(keyword)
  })

  const subtotalBelanja = matched
    .filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const subtotalPajak = matched
    .filter(p => p.jenis === 'Pajak' || p.jenis === 'Pajak LS')
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)

  const items = matched.slice(0, limit).map(p => ({
    id: p.id,
    tanggal: p.tanggal,
    jenis: p.jenis || '-',
    nomor_referensi: p.no_sp2d || p.nomor_ls || '-',
    keterangan: p.keterangan || '-',
    jumlah: Number(p.jumlah || 0),
    jumlah_rp: formatRupiah(p.jumlah || 0),
    sub_kegiatan: skMap.get(p.sub_kegiatan_id)?.nama || '-'
  }))

  const lines = [
    `### Daftar Penerimaan Kas & Pajak (TA ${tahunAnggaran})`,
    `- **Jumlah Transaksi**: ${matched.length} (ditampilkan ${items.length})`,
    `- **Subtotal Penerimaan SP2D / Belanja**: ${formatRupiah(subtotalBelanja)}`,
    `- **Subtotal Pungutan Pajak**: ${formatRupiah(subtotalPajak)}`,
    ''
  ]
  if (items.length > 0) {
    lines.push('| Tanggal | Jenis | No. Referensi | Keterangan | Jumlah |')
    lines.push('| :--- | :---: | :--- | :--- | ---: |')
    items.forEach(it => {
      lines.push(`| ${it.tanggal} | ${it.jenis} | ${it.nomor_referensi} | ${it.keterangan} | ${it.jumlah_rp} |`)
    })
  }

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      total_transaksi: matched.length,
      subtotal_belanja: subtotalBelanja,
      subtotal_belanja_rp: formatRupiah(subtotalBelanja),
      subtotal_pajak: subtotalPajak,
      subtotal_pajak_rp: formatRupiah(subtotalPajak),
      transaksi: items
    },
    markdown: lines.join('\n')
  }
}

function getRekapPajak(scoped, args = {}) {
  const { tahunAnggaran, penerimaan, pengeluaran } = scoped
  const filterBulan = args.bulan ? Number(args.bulan) : null
  const filterJenisPajak = (args.jenis_pajak || '').toLowerCase().trim()

  const kategoriOrder = ['PPN', 'PPh 21', 'PPh 22', 'PPh 23', 'PPh Pasal 4 Ayat 2', 'Lainnya']
  const buckets = new Map(kategoriOrder.map(k => [k, { jenis: k, pungut: 0, setor: 0, jumlah_transaksi_pungut: 0, jumlah_transaksi_setor: 0 }]))

  const pungutRows = penerimaan.filter(p => {
    const isTax = p.jenis === 'Pajak' || p.jenis === 'Pajak LS'
    if (!isTax) return false
    if (filterBulan && getMonthFromDate(p.tanggal) !== filterBulan) return false
    return true
  })

  const setorRows = pengeluaran.filter(p => {
    const isTax = p.jenis === 'Pajak' || p.jenis === 'Pajak LS' || /^(terima|setor|disetor)\s+pp(n|h)/i.test(p.keterangan || '')
    if (!isTax) return false
    if (filterBulan && getMonthFromDate(p.tanggal) !== filterBulan) return false
    return true
  })

  for (const r of pungutRows) {
    const kat = detectKategoriPajak(r.keterangan)
    if (filterJenisPajak && !kat.toLowerCase().includes(filterJenisPajak)) continue
    const b = buckets.get(kat)
    b.pungut += Number(r.jumlah || 0)
    b.jumlah_transaksi_pungut += 1
  }

  for (const r of setorRows) {
    const kat = detectKategoriPajak(r.keterangan)
    if (filterJenisPajak && !kat.toLowerCase().includes(filterJenisPajak)) continue
    const b = buckets.get(kat)
    b.setor += Number(r.jumlah || 0)
    b.jumlah_transaksi_setor += 1
  }

  const rincian = Array.from(buckets.values()).map(b => ({
    ...b,
    pungut_rp: formatRupiah(b.pungut),
    setor_rp: formatRupiah(b.setor),
    sisa: b.pungut - b.setor,
    sisa_rp: formatRupiah(b.pungut - b.setor),
    status: (b.pungut - b.setor) <= 0 ? 'LUNAS' : 'BELUM_DISETOR'
  }))

  const totalPungut = rincian.reduce((s, b) => s + b.pungut, 0)
  const totalSetor = rincian.reduce((s, b) => s + b.setor, 0)
  const totalSisa = totalPungut - totalSetor

  const lines = [
    `### Rekapitulasi Pungutan & Setoran Pajak (TA ${tahunAnggaran})${filterBulan ? ` - Bulan ${BULAN_NAMES[filterBulan - 1] || filterBulan}` : ''}`,
    `- **Total Pajak Dipungut**: ${formatRupiah(totalPungut)}`,
    `- **Total Pajak Disetor**: ${formatRupiah(totalSetor)}`,
    `- **Sisa Pajak Belum Disetor**: **${formatRupiah(totalSisa)}**`,
    '',
    '| Jenis Pajak | Pungut | Setor | Sisa | Status |',
    '| :--- | ---: | ---: | ---: | :---: |'
  ]
  rincian.forEach(b => {
    lines.push(`| ${b.jenis} | ${b.pungut_rp} | ${b.setor_rp} | ${b.sisa_rp} | ${b.status} |`)
  })

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      total_pungut: totalPungut,
      total_pungut_rp: formatRupiah(totalPungut),
      total_setor: totalSetor,
      total_setor_rp: formatRupiah(totalSetor),
      sisa_belum_setor: totalSisa,
      sisa_belum_setor_rp: formatRupiah(totalSisa),
      rincian_per_jenis: rincian
    },
    markdown: lines.join('\n')
  }
}

function runFinancialAudit(scoped, args = {}) {
  const { tahunAnggaran, subKegiatan, pengeluaran, penerimaan } = scoped
  const kategoriFilter = (args.kategori_filter || '').toLowerCase().trim()
  const findings = []

  const pengeluaranNonPajak = pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')

  // 1. Audit Kesalahan Kode Rekening
  for (const p of pengeluaranNonPajak) {
    const sk = subKegiatan.find(s => s.id === p.sub_kegiatan_id)
    const rek = sk?.kode_rekening?.find(r => r.id === p.kode_rekening_id)
    const rekUraian = (rek?.uraian || '').toLowerCase()
    const rekKode = rek?.kode || 'Tanpa Rekening'

    const rincianItems = (p.pengeluaran_rincian || []).map(r => `${r.uraian}${r.volume ? ` (${r.volume})` : ''}`).join(', ')
    const uraianStr = rincianItems || p.keterangan || 'Pengeluaran Belanja'
    const desc = uraianStr.toLowerCase()

    let issue = null
    if (desc.match(/\b(bbm|bensin|pertamax|solar|dexlite|pertalite|spbu)\b/i) &&
      !rekUraian.includes('bahan bakar') && !rekUraian.includes('bbm') && !rekUraian.includes('pemeliharaan')) {
      issue = {
        tingkat: 'CRITICAL',
        kategori: 'Salah Kode Rekening',
        transaksi: uraianStr,
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: `${rekKode} - ${rek?.uraian || 'N/A'}`,
        rekomendasi: 'Pindahkan ke Rekening Belanja Bahan Bakar Minyak dan Gas.'
      }
    } else if (desc.match(/\b(kertas|pulpen|pen|buku|map|tinta|toner|hvs|stopmap|amplop|stapler|atk)\b/i) &&
      !rekUraian.includes('tulis') && !rekUraian.includes('atk') && !rekUraian.includes('cetak')) {
      issue = {
        tingkat: 'WARNING',
        kategori: 'Salah Kode Rekening',
        transaksi: uraianStr,
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: `${rekKode} - ${rek?.uraian || 'N/A'}`,
        rekomendasi: 'Pindahkan ke Rekening Belanja Alat Tulis Kantor (ATK).'
      }
    } else if (desc.match(/\b(makan|minum|snack|nasi|katering|prasmanan|konsumsi|kue|coffee)\b/i) &&
      !rekUraian.includes('makan') && !rekUraian.includes('minum') && !rekUraian.includes('jamuan')) {
      issue = {
        tingkat: 'WARNING',
        kategori: 'Salah Kode Rekening',
        transaksi: uraianStr,
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: `${rekKode} - ${rek?.uraian || 'N/A'}`,
        rekomendasi: 'Pindahkan ke Rekening Belanja Makanan dan Minuman.'
      }
    } else if (desc.match(/\b(dinas|sppd|tiket|pesawat|hotel|penginapan|uang harian|taksi|travel)\b/i) &&
      !rekUraian.includes('perjalanan') && !rekUraian.includes('dinas')) {
      issue = {
        tingkat: 'CRITICAL',
        kategori: 'Salah Kode Rekening',
        transaksi: uraianStr,
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: `${rekKode} - ${rek?.uraian || 'N/A'}`,
        rekomendasi: 'Pindahkan ke Rekening Belanja Perjalanan Dinas.'
      }
    }
    if (issue) findings.push(issue)
  }

  // 2. Audit Kelengkapan Nomor Bukti
  for (const p of pengeluaranNonPajak) {
    const noBukti = String(p.no_bukti || p.nomor_ls || '').trim()
    if (!noBukti || noBukti === '-' || noBukti === '0') {
      findings.push({
        tingkat: 'WARNING',
        kategori: 'Tanpa Nomor Bukti / SPJ',
        transaksi: p.keterangan || 'Pengeluaran Tanpa Keterangan',
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: 'Nomor Bukti Kosong',
        rekomendasi: 'Lengkapi Nomor Bukti / SP2D / Kuitansi agar sah secara administrasi BKU.'
      })
    }
  }

  // 3. Audit Duplikasi Transaksi
  const seenMap = new Map()
  for (const p of pengeluaranNonPajak) {
    const key = `${p.tanggal}_${p.jumlah}_${String(p.keterangan || '').toLowerCase().trim()}`
    if (seenMap.has(key)) {
      const prev = seenMap.get(key)
      findings.push({
        tingkat: 'CRITICAL',
        kategori: 'Potensi Transaksi Ganda',
        transaksi: p.keterangan || 'Transaksi Pembayaran',
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: `Identik dengan ID ${prev.id}`,
        rekomendasi: 'Periksa kuitansi fisik karena terdeteksi 2 transaksi identik (tanggal, nominal, keterangan sama).'
      })
    } else {
      seenMap.set(key, p)
    }
  }

  // 4. Audit Potensi Kewajiban Pajak (Belanja >= 2 Juta tanpa catatan pajak)
  for (const p of pengeluaranNonPajak) {
    const hasLinkedTax = (p.pajak && p.pajak.length > 0) || penerimaan.some(pen =>
      (pen.jenis === 'Pajak' || pen.jenis === 'Pajak LS') &&
      pen.tanggal === p.tanggal &&
      ((p.no_bukti && pen.nomor_ls === p.no_bukti) || (p.nomor_ls && pen.nomor_ls === p.nomor_ls))
    )
    if (Number(p.jumlah || 0) >= 2000000 && !hasLinkedTax) {
      findings.push({
        tingkat: 'INFO',
        kategori: 'Potensi Kewajiban Pajak',
        transaksi: p.keterangan || 'Belanja Barang/Jasa >= Rp 2 Juta',
        tanggal: p.tanggal || '-',
        nominal: Number(p.jumlah || 0),
        nominal_rp: formatRupiah(p.jumlah || 0),
        rekening_aktif: 'Belum Terdeteksi Pungutan Pajak',
        rekomendasi: 'Belanja >= Rp 2.000.000 umumnya wajib PPN/PPh 22/23. Pastikan status pemungutan pajaknya.'
      })
    }
  }

  // 5. Audit Pelampauan Pagu DPA (Sub Kegiatan & Kode Rekening)
  for (const sk of subKegiatan) {
    let skPagu = 0
    let skReal = 0
    for (const r of (sk.kode_rekening || [])) {
      const rPagu = Number(r.pagu_anggaran || 0)
      const rReal = pengeluaranNonPajak
        .filter(p => p.kode_rekening_id === r.id)
        .reduce((s, p) => s + Number(p.jumlah || 0), 0)
      skPagu += rPagu
      skReal += rReal
      if (rReal > rPagu) {
        findings.push({
          tingkat: 'CRITICAL',
          kategori: 'Pagu Overbudget',
          transaksi: `Rekening ${r.kode} - ${r.uraian}`,
          tanggal: `TA ${tahunAnggaran}`,
          nominal: rReal - rPagu,
          nominal_rp: formatRupiah(rReal - rPagu),
          rekening_aktif: `Realisasi ${formatRupiah(rReal)} > Pagu ${formatRupiah(rPagu)}`,
          rekomendasi: 'Realisasi melampaui pagu kode rekening. Periksa kembali pembebanan rekening atau pergeseran anggaran.'
        })
      }
    }
    if (skReal > skPagu) {
      findings.push({
        tingkat: 'CRITICAL',
        kategori: 'Pagu Overbudget',
        transaksi: `Sub Kegiatan ${sk.kode} - ${sk.nama}`,
        tanggal: `TA ${tahunAnggaran}`,
        nominal: skReal - skPagu,
        nominal_rp: formatRupiah(skReal - skPagu),
        rekening_aktif: `Realisasi ${formatRupiah(skReal)} > Pagu ${formatRupiah(skPagu)}`,
        rekomendasi: 'Pagu Sub Kegiatan terlampaui.'
      })
    }
  }

  // 6. Audit Sisa Pajak Belum Disetor
  const rekapPajak = getRekapPajak(scoped).data
  if (rekapPajak.sisa_belum_setor > 0) {
    findings.push({
      tingkat: 'WARNING',
      kategori: 'Pajak Belum Disetor',
      transaksi: 'Saldo Pajak Terutang Belum Disetor ke Kas Negara',
      tanggal: `TA ${tahunAnggaran}`,
      nominal: rekapPajak.sisa_belum_setor,
      nominal_rp: rekapPajak.sisa_belum_setor_rp,
      rekening_aktif: `Pungut ${rekapPajak.total_pungut_rp} vs Setor ${rekapPajak.total_setor_rp}`,
      rekomendasi: 'Segera buat setoran pajak (NTPN/e-Billing) atas saldo pungutan pajak yang masih mengendap.'
    })
  }

  const filteredFindings = kategoriFilter
    ? findings.filter(f => f.kategori.toLowerCase().includes(kategoriFilter) || f.tingkat.toLowerCase() === kategoriFilter)
    : findings

  const criticalCount = findings.filter(f => f.tingkat === 'CRITICAL').length
  const warningCount = findings.filter(f => f.tingkat === 'WARNING').length
  const infoCount = findings.filter(f => f.tingkat === 'INFO').length

  let healthScore = 100 - (criticalCount * 15) - (warningCount * 5) - (infoCount * 2)
  if (healthScore < 0) healthScore = 0

  let healthStatus = 'SANGAT SEHAT (COMPLIANT)'
  if (healthScore < 60) healthStatus = 'BAHAYA / PERLU TINDAKAN SEGERA'
  else if (healthScore < 85) healthStatus = 'PERLU PERHATIAN (WARNING)'

  const lines = [
    `### Hasil Audit Diagnostik Keuangan BendaharaApp (TA ${tahunAnggaran})`,
    `- **Skor Kesehatan Administrasi**: **${healthScore}/100** (${healthStatus})`,
    `- **Ringkasan Temuan**: ${criticalCount} Kritis | ${warningCount} Peringatan | ${infoCount} Info (Total ${findings.length} temuan)`,
    ''
  ]
  if (filteredFindings.length > 0) {
    lines.push('| Tingkat | Tanggal | Kategori | Transaksi / Objek | Nominal | Rekomendasi |')
    lines.push('| :---: | :--- | :--- | :--- | ---: | :--- |')
    filteredFindings.slice(0, 60).forEach(f => {
      lines.push(`| ${f.tingkat} | ${f.tanggal} | ${f.kategori} | ${f.transaksi} | ${f.nominal_rp} | ${f.rekomendasi} |`)
    })
  } else {
    lines.push('Tidak ditemukan temuan pelanggaran atau ketidaksesuaian pada cakupan audit ini.')
  }

  return {
    data: {
      tahun_anggaran: tahunAnggaran,
      health_score: healthScore,
      health_status: healthStatus,
      critical_count: criticalCount,
      warning_count: warningCount,
      info_count: infoCount,
      total_findings: findings.length,
      findings: filteredFindings
    },
    markdown: lines.join('\n')
  }
}

function simulateRencanaBelanja(scoped, args = {}) {
  const nominal = Number(args.nominal || 0)
  if (Number.isNaN(nominal) || nominal <= 0) {
    throw new Error('Parameter "nominal" harus berupa angka lebih besar dari 0.')
  }

  const ringkasan = computeRingkasanBku(scoped).data
  const rakResult = computeRakBulanan(scoped, {
    bulan: args.bulan,
    sub_kegiatan_keyword: args.sub_kegiatan_keyword
  }).data

  let scopePagu = ringkasan.pagu_dpa
  let scopeRealisasi = ringkasan.realisasi_belanja
  let scopeLabel = `Seluruh DPA TA ${scoped.tahunAnggaran}`

  if (args.sub_kegiatan_keyword || args.kode_rekening) {
    const paguRes = computePaguDanRealisasi(scoped, {
      sub_kegiatan_keyword: args.sub_kegiatan_keyword,
      kode_rekening: args.kode_rekening
    }).data
    if (args.kode_rekening) {
      const matchedReks = paguRes.items.flatMap(sk => sk.kode_rekening)
      scopePagu = matchedReks.reduce((s, r) => s + r.pagu, 0)
      scopeRealisasi = matchedReks.reduce((s, r) => s + r.realisasi, 0)
      scopeLabel = matchedReks[0] ? `${matchedReks[0].kode} - ${matchedReks[0].uraian}` : `Filter Rekening: ${args.kode_rekening}`
    } else if (paguRes.items.length > 0) {
      scopePagu = paguRes.items.reduce((s, sk) => s + sk.pagu, 0)
      scopeRealisasi = paguRes.items.reduce((s, sk) => s + sk.realisasi, 0)
      scopeLabel = paguRes.items[0].nama
    }
  }

  const sisaPaguSebelum = scopePagu - scopeRealisasi
  const sisaPaguSesudah = sisaPaguSebelum - nominal
  const sisaRakSesudah = rakResult.selisih_rak - nominal
  const cukupPagu = sisaPaguSesudah >= 0
  const cukupRak = sisaRakSesudah >= 0

  let statusSimulasi = 'LAYAK_EKSEKUSI'
  if (!cukupPagu) statusSimulasi = 'DITOLAK_OVERBUDGET'
  else if (!cukupRak) statusSimulasi = 'PERINGATAN_MELEBIHI_RAK'

  const data = {
    tahun_anggaran: scoped.tahunAnggaran,
    target_lingkup: scopeLabel,
    bulan_rak: rakResult.bulan,
    nominal_rencana: nominal,
    nominal_rencana_rp: formatRupiah(nominal),
    pagu_lingkup: scopePagu,
    realisasi_saat_ini: scopeRealisasi,
    sisa_pagu_sebelum: sisaPaguSebelum,
    sisa_pagu_sesudah: sisaPaguSesudah,
    sisa_pagu_sesudah_rp: formatRupiah(sisaPaguSesudah),
    cukup_pagu_dpa: cukupPagu,
    rak_akumulatif_sd_bulan: rakResult.total_rak_akumulatif,
    sisa_rak_sebelum: rakResult.selisih_rak,
    sisa_rak_sesudah: sisaRakSesudah,
    sisa_rak_sesudah_rp: formatRupiah(sisaRakSesudah),
    cukup_rak_bulanan: cukupRak,
    saldo_kas_bendahara_saat_ini: ringkasan.saldo_kas_bendahara,
    cukup_saldo_kas_gu: ringkasan.saldo_kas_bendahara >= nominal,
    status_simulasi: statusSimulasi
  }

  const markdown = [
    `### Simulasi Rencana Belanja (${data.nominal_rencana_rp})`,
    `- **Lingkup Anggaran**: ${data.target_lingkup}`,
    `- **Status Kelayakan**: **${statusSimulasi}**`,
    `- **Pagu DPA**: Sisa sebelum = ${formatRupiah(sisaPaguSebelum)} -> Sisa sesudah = **${data.sisa_pagu_sesudah_rp}** (${cukupPagu ? 'CUKUP' : 'TIDAK CUKUP'})`,
    `- **RAK s.d ${data.bulan_rak}**: Sisa sebelum = ${formatRupiah(rakResult.selisih_rak)} -> Sisa sesudah = **${data.sisa_rak_sesudah_rp}** (${cukupRak ? 'CUKUP' : 'MELEBIHI RAK'})`,
    `- **Saldo Kas UP/GU Saat Ini**: ${formatRupiah(ringkasan.saldo_kas_bendahara)} (${data.cukup_saldo_kas_gu ? 'Cukup untuk GU' : 'Saldo UP/GU tidak mencukupi; pertimbangkan LS atau SP2D GU'})`
  ].join('\n')

  return { data, markdown }
}

function getInfoInstansiDanPeriode(scoped) {
  const { tahunAnggaran, settings, periodeKunci } = scoped
  const lockedMonths = periodeKunci.map(pk => ({
    bulan: pk.bulan,
    nama_bulan: BULAN_NAMES[(Number(pk.bulan) || 1) - 1] || String(pk.bulan),
    dikunci_oleh: pk.locked_by || 'Admin',
    catatan: pk.catatan || ''
  }))

  const data = {
    tahun_anggaran_aktif: tahunAnggaran,
    daftar_tahun_anggaran: Array.isArray(settings.daftar_tahun_anggaran) ? settings.daftar_tahun_anggaran : [tahunAnggaran],
    instansi: {
      nama_pemda: settings.nama_pemda || '-',
      nama_skpd: settings.nama_skpd || '-',
      unit_kerja: settings.unit_kerja || '-',
      unit_kerja_kode: settings.unit_kerja_kode || '-',
      lokasi_wilayah: settings.lokasi_wilayah || '-',
      alamat_kantor: settings.alamat_kantor || '-'
    },
    pejabat_penandatangan: {
      kpa_nama: settings.kpa_nama || '-',
      kpa_nip: settings.kpa_nip || '-',
      bendahara_nama: settings.bendahara_nama || '-',
      bendahara_nip: settings.bendahara_nip || '-',
      ppk_nama: settings.ppk_nama || '-'
    },
    periode_bku_terkunci: lockedMonths
  }

  const markdown = [
    `### Informasi Instansi & Penguncian Periode BKU (TA ${tahunAnggaran})`,
    `- **Instansi / Unit Kerja**: ${data.instansi.unit_kerja} (${data.instansi.nama_skpd})`,
    `- **KPA**: ${data.pejabat_penandatangan.kpa_nama} (NIP ${data.pejabat_penandatangan.kpa_nip})`,
    `- **Bendahara Pengeluaran**: ${data.pejabat_penandatangan.bendahara_nama} (NIP ${data.pejabat_penandatangan.bendahara_nip})`,
    `- **Bulan BKU Terkunci (${tahunAnggaran})**: ${lockedMonths.length > 0 ? lockedMonths.map(m => m.nama_bulan).join(', ') : 'Belum ada bulan yang dikunci'}`
  ].join('\n')

  return { data, markdown }
}

// ─── Tool 11: Input Transaksi Penerimaan ──────────────────────────────────────

async function inputTransaksiPenerimaan(scoped, dataset, args = {}, customProvider = null) {
  const validJenis = ['UP', 'GU', 'TU', 'LS', 'Pajak', 'Pajak LS']
  const jenis = args.jenis
  if (!validJenis.includes(jenis)) {
    throw new Error(`Jenis penerimaan tidak valid. Pilih salah satu: ${validJenis.join(', ')}.`)
  }

  const tanggal = String(args.tanggal || '').trim()
  const { tahun } = validateAndCheckTanggal(tanggal, dataset.periodeKunci)
  const targetScoped = tahun === scoped.tahunAnggaran ? scoped : scopeByYear(dataset, tahun)

  const jumlah = Math.round(Number(args.jumlah || 0))
  if (Number.isNaN(jumlah) || jumlah <= 0) {
    throw new Error('Parameter "jumlah" harus berupa angka lebih besar dari 0.')
  }

  let subKegiatan = null
  let kodeRekening = null
  if (jenis === 'LS' || args.sub_kegiatan_id || args.sub_kegiatan_kode || args.kode_rekening_id || args.kode_rekening_kode) {
    const resolved = resolveSubKegiatanAndRekening(targetScoped, args, jenis === 'LS')
    subKegiatan = resolved.subKegiatan
    kodeRekening = resolved.kodeRekening
    if (jenis === 'LS' && !subKegiatan) {
      throw new Error('Sub Kegiatan wajib diisi/ditemukan untuk penerimaan LS.')
    }
  }

  const ppn = Math.round(Number(args.ppn || 0))
  const pph = Math.round(Number(args.pph || 0))
  const pphJenis = String(args.pph_jenis || 'PPh 23').trim()
  const langsungBayar = Boolean(args.langsung_bayar)

  const rawKet = String(args.keterangan || '')
    .replace(/^(diterima belanja|dibayar belanja|belanja|diterima|dibayar)\s+/i, '')
    .trim()

  const hasTaxOrAutoPay = jenis === 'LS' && (langsungBayar || ppn > 0 || pph > 0)
  const packageRef = (args.nomor_ls && String(args.nomor_ls).trim())
    ? String(args.nomor_ls).trim()
    : (hasTaxOrAutoPay ? `LS-${Date.now()}` : null)

  const ketPenerimaan = jenis === 'LS'
    ? (`Diterima Belanja ${rawKet}`.trim() || 'Diterima Belanja LS')
    : (rawKet || `Penerimaan ${jenis}`)

  const penerimaanPayloads = [{
    jenis,
    tanggal,
    nomor_ls: packageRef,
    sub_kegiatan_id: jenis === 'LS' ? subKegiatan.id : null,
    kode_rekening_id: jenis === 'LS' ? kodeRekening.id : null,
    jumlah,
    keterangan: ketPenerimaan
  }]

  if (jenis === 'LS' && ppn > 0) {
    penerimaanPayloads.push({
      jenis: 'Pajak LS',
      tanggal,
      nomor_ls: packageRef,
      sub_kegiatan_id: subKegiatan.id,
      kode_rekening_id: kodeRekening.id,
      jumlah: ppn,
      keterangan: 'Diterima PPN'
    })
  }

  if (jenis === 'LS' && pph > 0) {
    penerimaanPayloads.push({
      jenis: 'Pajak LS',
      tanggal,
      nomor_ls: packageRef,
      sub_kegiatan_id: subKegiatan.id,
      kode_rekening_id: kodeRekening.id,
      jumlah: pph,
      keterangan: `Diterima ${pphJenis}`
    })
  }

  const insertedPenerimaan = await insertRowsToDatabase('penerimaan', penerimaanPayloads, customProvider)
  const insertedPengeluaran = []

  if (jenis === 'LS' && langsungBayar) {
    const ketPengeluaran = `Dibayar Belanja ${rawKet}`.trim() || 'Dibayar Belanja LS'
    const pengMainRows = await insertRowsToDatabase('pengeluaran', [{
      tanggal,
      jenis: 'LS',
      no_bukti: packageRef,
      sub_kegiatan_id: subKegiatan.id,
      kode_rekening_id: kodeRekening.id,
      jumlah,
      keterangan: ketPengeluaran
    }], customProvider)
    const pengMain = pengMainRows[0]
    if (pengMain?.id) {
      await insertRowsToDatabase('pengeluaran_rincian', [{
        pengeluaran_id: pengMain.id,
        uraian: ketPengeluaran,
        volume: null,
        jumlah
      }], customProvider)
    }
    insertedPengeluaran.push(...pengMainRows)

    if (ppn > 0) {
      const ppnRows = await insertRowsToDatabase('pengeluaran', [{
        tanggal,
        jenis: 'Pajak LS',
        no_bukti: packageRef,
        sub_kegiatan_id: subKegiatan.id,
        kode_rekening_id: kodeRekening.id,
        jumlah: ppn,
        keterangan: 'Disetor PPN'
      }], customProvider)
      if (ppnRows[0]?.id) {
        await insertRowsToDatabase('pengeluaran_rincian', [{
          pengeluaran_id: ppnRows[0].id,
          uraian: 'Disetor PPN',
          volume: null,
          jumlah: ppn
        }], customProvider)
      }
      insertedPengeluaran.push(...ppnRows)
    }

    if (pph > 0) {
      const pphRows = await insertRowsToDatabase('pengeluaran', [{
        tanggal,
        jenis: 'Pajak LS',
        no_bukti: packageRef,
        sub_kegiatan_id: subKegiatan.id,
        kode_rekening_id: kodeRekening.id,
        jumlah: pph,
        keterangan: `Disetor ${pphJenis}`
      }], customProvider)
      if (pphRows[0]?.id) {
        await insertRowsToDatabase('pengeluaran_rincian', [{
          pengeluaran_id: pphRows[0].id,
          uraian: `Disetor ${pphJenis}`,
          volume: null,
          jumlah: pph
        }], customProvider)
      }
      insertedPengeluaran.push(...pphRows)
    }
  }

  const data = {
    status: 'SAVED',
    tahun_anggaran: tahun,
    jenis,
    tanggal,
    jumlah,
    jumlah_rp: formatRupiah(jumlah),
    nomor_referensi: packageRef,
    langsung_bayar: langsungBayar,
    inserted_penerimaan_count: insertedPenerimaan.length,
    inserted_pengeluaran_count: insertedPengeluaran.length,
    penerimaan_records: insertedPenerimaan,
    pengeluaran_records: insertedPengeluaran
  }

  const lines = [
    `### Transaksi Penerimaan Berhasil Disimpan`,
    `- **Tanggal**: ${tanggal} (TA ${tahun})`,
    `- **Jenis**: ${jenis}`,
    `- **Nominal Utama**: **${formatRupiah(jumlah)}**`,
    `- **Nomor Referensi / SP2D**: ${packageRef || '-'}`,
    subKegiatan ? `- **Sub Kegiatan**: ${subKegiatan.kode} - ${subKegiatan.nama}` : null,
    kodeRekening ? `- **Kode Rekening**: ${kodeRekening.kode} - ${kodeRekening.uraian}` : null,
    `- **Baris Penerimaan Tercatat**: ${insertedPenerimaan.length}`,
    insertedPengeluaran.length > 0 ? `- **Otomatis Langsung Bayar (Pengeluaran & Setor Pajak LS)**: ${insertedPengeluaran.length} baris tercatat` : null
  ].filter(Boolean)

  return { data, markdown: lines.join('\n') }
}

// ─── Tool 12: Input Transaksi Pengeluaran ─────────────────────────────────────

async function inputTransaksiPengeluaran(scoped, dataset, args = {}, customProvider = null) {
  const validJenis = ['GU', 'UP', 'TU', 'KKPD', 'LS', 'Pajak', 'Pajak LS']
  const jenis = args.jenis || 'GU'
  if (!validJenis.includes(jenis)) {
    throw new Error(`Jenis pengeluaran tidak valid. Pilih salah satu: ${validJenis.join(', ')}.`)
  }

  const tanggal = String(args.tanggal || '').trim()
  const { tahun, bulan } = validateAndCheckTanggal(tanggal, dataset.periodeKunci)
  const targetScoped = tahun === scoped.tahunAnggaran ? scoped : scopeByYear(dataset, tahun)

  const rincianInput = Array.isArray(args.rincian) ? args.rincian : []
  let rincianItems = []
  let amount = 0

  if (rincianInput.length > 0) {
    rincianItems = rincianInput.map(item => {
      const itemJumlah = Math.round(Number(item.jumlah || 0))
      if (!item.uraian || Number.isNaN(itemJumlah) || itemJumlah <= 0) {
        throw new Error('Setiap item pada "rincian" wajib memiliki "uraian" dan "jumlah" > 0.')
      }
      return {
        uraian: String(item.uraian).trim(),
        volume: item.volume !== undefined && item.volume !== null ? String(item.volume) : null,
        jumlah: itemJumlah
      }
    })
    amount = rincianItems.reduce((s, r) => s + r.jumlah, 0)
  } else {
    amount = Math.round(Number(args.jumlah || 0))
    if (Number.isNaN(amount) || amount <= 0) {
      throw new Error('Parameter "jumlah" (atau daftar "rincian") wajib bernilai lebih besar dari 0.')
    }
    const ketUtama = String(args.keterangan || '').trim()
    if (!ketUtama) {
      throw new Error('Parameter "keterangan" wajib diisi untuk pengeluaran.')
    }
    rincianItems = [{ uraian: ketUtama, volume: null, jumlah: amount }]
  }

  const isTaxPayment = jenis === 'Pajak' || jenis === 'Pajak LS'
  const { subKegiatan, kodeRekening } = resolveSubKegiatanAndRekening(targetScoped, args, !isTaxPayment)

  if (!isTaxPayment && (!subKegiatan || !kodeRekening)) {
    throw new Error('Sub Kegiatan dan Kode Rekening wajib valid untuk pengeluaran belanja.')
  }

  // Validasi Pagu, RAK, dan Saldo Kas untuk pengeluaran non-pajak
  let sisaPaguSesudah = null
  if (!isTaxPayment) {
    const pengeluaranNonPajak = targetScoped.pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')
    const realisasiRek = pengeluaranNonPajak
      .filter(p => p.kode_rekening_id === kodeRekening.id)
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)
    const sisaPaguRek = Number(kodeRekening.pagu_anggaran || 0) - realisasiRek
    if (amount > sisaPaguRek) {
      throw new Error(`Ditolak: Jumlah pengeluaran (${formatRupiah(amount)}) melebihi sisa pagu rekening ${kodeRekening.kode} (${formatRupiah(sisaPaguRek)}).`)
    }
    sisaPaguSesudah = sisaPaguRek - amount

    // Cek RAK akumulatif s.d bulan transaksi (kecuali jika bypass_rak_check = true)
    if (!args.bypass_rak_check) {
      let rakAcc = 0
      for (let i = 0; i < bulan; i++) {
        rakAcc += Number(kodeRekening[RAK_KEYS[i]] || 0)
      }
      if (rakAcc > 0) {
        const realSdBulan = pengeluaranNonPajak
          .filter(p => {
            const m = getMonthFromDate(p.tanggal)
            return p.kode_rekening_id === kodeRekening.id && m !== null && m <= bulan
          })
          .reduce((s, p) => s + Number(p.jumlah || 0), 0)
        const sisaRak = rakAcc - realSdBulan
        if (amount > sisaRak) {
          throw new Error(`Ditolak: Pengeluaran (${formatRupiah(amount)}) melebihi sisa RAK s.d ${BULAN_NAMES[bulan - 1]} (${formatRupiah(sisaRak)}). Gunakan bypass_rak_check: true jika memang diizinkan.`)
        }
      }
    }

    // Cek Saldo Kas UP/GU jika bukan LS
    if (jenis !== 'LS') {
      const ringkasan = computeRingkasanBku(targetScoped).data
      if (amount > ringkasan.saldo_kas_bendahara) {
        throw new Error(`Ditolak: Saldo kas bendahara (UP/GU) saat ini hanya ${formatRupiah(ringkasan.saldo_kas_bendahara)}, tidak mencukupi untuk pengeluaran ${formatRupiah(amount)}.`)
      }
    }
  }

  const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase()
  const noBukti = (args.no_bukti && String(args.no_bukti).trim())
    ? String(args.no_bukti).trim()
    : `BPP-${tahun}${String(bulan).padStart(2, '0')}-${Date.now()}-${randomSuffix}`

  const mainKeterangan = String(args.keterangan || rincianItems[0]?.uraian || 'Pengeluaran Belanja').trim()

  const insertedPeng = await insertRowsToDatabase('pengeluaran', [{
    tanggal,
    jenis,
    no_bukti: noBukti,
    sub_kegiatan_id: subKegiatan?.id || null,
    kode_rekening_id: kodeRekening?.id || null,
    jumlah: amount,
    keterangan: mainKeterangan
  }], customProvider)

  const parentId = insertedPeng[0]?.id
  let insertedRincian = []
  if (parentId && !isTaxPayment && rincianItems.length > 0) {
    insertedRincian = await insertRowsToDatabase('pengeluaran_rincian', rincianItems.map(r => ({
      pengeluaran_id: parentId,
      uraian: r.uraian,
      volume: r.volume,
      jumlah: r.jumlah
    })), customProvider)
  }

  // Opsional catat pungutan/setoran pajak pendamping jika ada ppn / pph
  const ppn = Math.round(Number(args.ppn || 0))
  const pph = Math.round(Number(args.pph || 0))
  const pphJenis = String(args.pph_jenis || 'PPh 22').trim()
  const langsungSetorPajak = Boolean(args.langsung_setor_pajak)
  const insertedTaxPen = []
  const insertedTaxPeng = []

  if (!isTaxPayment && (ppn > 0 || pph > 0)) {
    const taxKind = jenis === 'LS' ? 'Pajak LS' : 'Pajak'
    const taxPenPayloads = []
    const taxPengPayloads = []

    if (ppn > 0) {
      taxPenPayloads.push({
        jenis: taxKind,
        tanggal,
        nomor_ls: noBukti,
        sub_kegiatan_id: subKegiatan?.id || null,
        kode_rekening_id: kodeRekening?.id || null,
        jumlah: ppn,
        keterangan: jenis === 'LS' ? 'Diterima PPN' : 'Pungutan PPN'
      })
      if (langsungSetorPajak) {
        taxPengPayloads.push({
          tanggal,
          jenis: taxKind,
          no_bukti: noBukti,
          sub_kegiatan_id: subKegiatan?.id || null,
          kode_rekening_id: kodeRekening?.id || null,
          jumlah: ppn,
          keterangan: jenis === 'LS' ? 'Disetor PPN' : 'Setoran PPN'
        })
      }
    }

    if (pph > 0) {
      taxPenPayloads.push({
        jenis: taxKind,
        tanggal,
        nomor_ls: noBukti,
        sub_kegiatan_id: subKegiatan?.id || null,
        kode_rekening_id: kodeRekening?.id || null,
        jumlah: pph,
        keterangan: jenis === 'LS' ? `Diterima ${pphJenis}` : `Pungutan ${pphJenis}`
      })
      if (langsungSetorPajak) {
        taxPengPayloads.push({
          tanggal,
          jenis: taxKind,
          no_bukti: noBukti,
          sub_kegiatan_id: subKegiatan?.id || null,
          kode_rekening_id: kodeRekening?.id || null,
          jumlah: pph,
          keterangan: jenis === 'LS' ? `Disetor ${pphJenis}` : `Setoran ${pphJenis}`
        })
      }
    }

    if (taxPenPayloads.length > 0) {
      insertedTaxPen.push(...await insertRowsToDatabase('penerimaan', taxPenPayloads, customProvider))
    }
    if (taxPengPayloads.length > 0) {
      insertedTaxPeng.push(...await insertRowsToDatabase('pengeluaran', taxPengPayloads, customProvider))
    }
  }

  const data = {
    status: 'SAVED',
    tahun_anggaran: tahun,
    jenis,
    tanggal,
    no_bukti: noBukti,
    jumlah: amount,
    jumlah_rp: formatRupiah(amount),
    sub_kegiatan: subKegiatan ? `${subKegiatan.kode} - ${subKegiatan.nama}` : null,
    kode_rekening: kodeRekening ? `${kodeRekening.kode} - ${kodeRekening.uraian}` : null,
    sisa_pagu_rekening_sesudah: sisaPaguSesudah,
    sisa_pagu_rekening_sesudah_rp: sisaPaguSesudah !== null ? formatRupiah(sisaPaguSesudah) : null,
    pengeluaran_record: insertedPeng[0] || null,
    rincian_count: insertedRincian.length,
    pajak_pungutan_count: insertedTaxPen.length,
    pajak_setoran_count: insertedTaxPeng.length
  }

  const lines = [
    `### Transaksi Pengeluaran Berhasil Disimpan`,
    `- **Tanggal**: ${tanggal} (TA ${tahun})`,
    `- **Jenis**: ${jenis}`,
    `- **No. Bukti**: ${noBukti}`,
    `- **Keterangan**: ${mainKeterangan}`,
    `- **Nominal Total**: **${formatRupiah(amount)}** (${rincianItems.length} item rincian)`,
    subKegiatan ? `- **Sub Kegiatan**: ${subKegiatan.kode} - ${subKegiatan.nama}` : null,
    kodeRekening ? `- **Kode Rekening**: ${kodeRekening.kode} - ${kodeRekening.uraian}` : null,
    sisaPaguSesudah !== null ? `- **Sisa Pagu Rekening Sekarang**: ${formatRupiah(sisaPaguSesudah)}` : null,
    insertedTaxPen.length > 0 ? `- **Pajak Pendamping Tercatat**: ${insertedTaxPen.length} pungutan, ${insertedTaxPeng.length} setoran` : null
  ].filter(Boolean)

  return { data, markdown: lines.join('\n') }
}

// ─── Tool 13: Download / Export Laporan Keuangan ──────────────────────────────

function buildBkuRowsForExport(scoped, filterBulan = null) {
  const { penerimaan, pengeluaran, subKegiatan } = scoped
  const skMap = new Map(subKegiatan.map(s => [s.id, s]))
  const rekMap = new Map()
  for (const sk of subKegiatan) {
    for (const r of (sk.kode_rekening || [])) rekMap.set(r.id, r)
  }

  const combined = [
    ...penerimaan.map(p => {
      const sk = skMap.get(p.sub_kegiatan_id)
      const rek = rekMap.get(p.kode_rekening_id)
      let fullCode = sk && rek ? `${sk.kode}.${rek.kode}` : ''
      if (p.jenis === 'Pajak' || p.jenis === 'Pajak LS') fullCode = 'Pajak'
      return {
        tanggal: p.tanggal,
        no_bukti: p.nomor_ls || p.no_sp2d || '',
        kode_rekening: fullCode,
        uraian: p.keterangan || `Penerimaan ${p.jenis}`,
        penerimaan: Number(p.jumlah || 0),
        pengeluaran: 0,
        urutan: p.urutan || 0,
        sort_rekening: sk && rek ? `${sk.kode}.${rek.kode}` : ''
      }
    }),
    ...pengeluaran.map(p => {
      const sk = skMap.get(p.sub_kegiatan_id)
      const rek = rekMap.get(p.kode_rekening_id)
      let fullCode = sk && rek ? `${sk.kode}.${rek.kode}` : ''
      const rincianText = (p.pengeluaran_rincian || []).length > 0
        ? p.pengeluaran_rincian.map(r => `${r.uraian}${r.volume ? ` (${r.volume})` : ''}`).join(', ')
        : (p.keterangan || 'Belanja')
      const isTax = p.jenis === 'Pajak' || p.jenis === 'Pajak LS' || /^(setoran|disetor)\s+pp(n|h)/i.test(rincianText)
      if (isTax) fullCode = 'Pajak'
      return {
        tanggal: p.tanggal,
        no_bukti: p.no_bukti || p.nomor_ls || '',
        kode_rekening: fullCode,
        uraian: rincianText,
        penerimaan: 0,
        pengeluaran: Number(p.jumlah || 0),
        urutan: p.urutan || 0,
        sort_rekening: sk && rek ? `${sk.kode}.${rek.kode}` : ''
      }
    })
  ].sort((a, b) => {
    const diff = new Date(a.tanggal) - new Date(b.tanggal)
    if (diff !== 0) return diff
    if (a.urutan !== b.urutan) return (a.urutan || 0) - (b.urutan || 0)
    return (a.sort_rekening || '').localeCompare(b.sort_rekening || '')
  })

  let debetLalu = 0
  let kreditLalu = 0
  const rowsPeriod = []
  for (const row of combined) {
    const m = getMonthFromDate(row.tanggal)
    if (filterBulan) {
      if (m !== null && m < filterBulan) {
        debetLalu += row.penerimaan
        kreditLalu += row.pengeluaran
      } else if (m === filterBulan) {
        rowsPeriod.push(row)
      }
    } else {
      rowsPeriod.push(row)
    }
  }

  let runningBalance = debetLalu - kreditLalu
  const formattedRows = rowsPeriod.map((r, idx) => {
    runningBalance += (r.penerimaan - r.pengeluaran)
    return {
      NO: idx + 1,
      TANGGAL: r.tanggal,
      NO_BUKTI: r.no_bukti,
      KODE_REKENING: r.kode_rekening,
      URAIAN: r.uraian,
      PENERIMAAN: r.penerimaan,
      PENGELUARAN: r.pengeluaran,
      SALDO: runningBalance
    }
  })

  const debetIni = rowsPeriod.reduce((s, r) => s + r.penerimaan, 0)
  const kreditIni = rowsPeriod.reduce((s, r) => s + r.pengeluaran, 0)

  return {
    rows: formattedRows,
    totals: {
      debetLalu,
      kreditLalu,
      debetIni,
      kreditIni,
      debetSdIni: debetLalu + debetIni,
      kreditSdIni: kreditLalu + kreditIni,
      saldoAkhir: (debetLalu + debetIni) - (kreditLalu + kreditIni)
    }
  }
}

function downloadLaporanKeuangan(scoped, args = {}) {
  const { tahunAnggaran } = scoped
  let jenisLaporan = String(args.jenis_laporan || 'bku').toLowerCase().trim()
  let tipeLaporan = String(args.tipe_laporan || (args.pertengahan ? 'pertengahan' : 'akhir')).toLowerCase().trim()

  // Shorthand support: e.g. bku_pertengahan -> jenisLaporan='bku', tipeLaporan='pertengahan'
  if (jenisLaporan.endsWith('_pertengahan')) {
    jenisLaporan = jenisLaporan.replace(/_pertengahan$/, '') || 'bku'
    tipeLaporan = 'pertengahan'
  }
  if (tipeLaporan !== 'pertengahan') tipeLaporan = 'akhir'

  const tanggalLaporan = args.tanggal_laporan || null
  const tanggalPertengahan = args.tanggal_pertengahan || null

  const pdfReportTypes = [
    'bku', 'bku_triwulan', 'bku_sub_kegiatan', 'realisasi', 'realisasi_triwulan',
    'lpj', 'lpj_administratif', 'lpj_periode', 'pajak', 'buku_pembantu_pajak',
    'bank', 'buku_simpanan_bank', 'buku_pembantu_rekening',
    'rekap_bulanan', 'rppua', 'rppua_2', 'rppup', 'rppup_2',
    'register_kas', 'register_kas_2', 'ba_pemeriksaan_kas', 'ba_penutupan_kas', 'lengkap'
  ]
  const tabularReportTypes = ['lengkap', 'bku', 'realisasi', 'pajak', 'pengeluaran', 'penerimaan']
  const format = String(args.format || 'pdf').toLowerCase().trim()

  if (!['pdf', 'xlsx', 'csv', 'json'].includes(format)) {
    throw new Error('Parameter "format" harus salah satu dari: pdf, xlsx, csv, json.')
  }

  const filterBulan = (args.bulan !== undefined && args.bulan !== null && args.bulan !== '')
    ? resolveBulanIndex(args.bulan) + 1
    : null
  const bulanLabel = filterBulan ? BULAN_NAMES[filterBulan - 1] : BULAN_NAMES[new Date().getMonth()]

  const outputDir = args.output_dir
    ? path.resolve(String(args.output_dir))
    : path.join(__dirname, '..', 'exports')
  fs.mkdirSync(outputDir, { recursive: true })

  if (format === 'pdf') {
    if (!pdfReportTypes.includes(jenisLaporan)) {
      throw new Error(`Jenis laporan PDF "${jenisLaporan}" tidak dikenal. Pilihan: ${pdfReportTypes.join(', ')}.`)
    }
    const { buffer, defaultFileName, pageCount, reportTitle, cutoffDateStr } = generateOfficialPdfBuffer(scoped, {
      jenisLaporan,
      filterBulan,
      tipeLaporan,
      tanggalLaporan,
      tanggalPertengahan
    })
    const now = new Date()
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`
    const extIdx = defaultFileName.lastIndexOf('.')
    const stampedName = extIdx !== -1
      ? `${defaultFileName.slice(0, extIdx)}_${stamp}.pdf`
      : `${defaultFileName}_${stamp}.pdf`
    const filePath = path.join(outputDir, stampedName)
    const latestPath = path.join(outputDir, defaultFileName)

    fs.writeFileSync(filePath, buffer)
    fs.writeFileSync(latestPath, buffer)
    const stat = fs.statSync(filePath)

    const port = Number(process.env.MCP_PORT || 3100)
    const downloadPath = `/reports/download?jenis_laporan=${encodeURIComponent(jenisLaporan)}&tahun_anggaran=${tahunAnggaran}&bulan=${encodeURIComponent(filterBulan || '')}&tipe_laporan=${encodeURIComponent(tipeLaporan)}${tanggalLaporan ? `&tanggal_laporan=${encodeURIComponent(tanggalLaporan)}` : ''}&format=pdf`

    const data = {
      status: 'EXPORTED',
      jenis_laporan: jenisLaporan,
      tipe_laporan: tipeLaporan,
      cutoff_date: cutoffDateStr,
      report_title: reportTitle,
      format: 'pdf',
      tahun_anggaran: tahunAnggaran,
      periode: bulanLabel,
      page_count: pageCount,
      file_name: stampedName,
      latest_file_name: defaultFileName,
      file_path: filePath,
      latest_path: latestPath,
      size_bytes: stat.size,
      download_url_path: downloadPath,
      download_url_local: `http://localhost:${port}${downloadPath}`
    }

    const markdown = [
      `### Laporan Resmi PDF Berhasil Dibuat (${reportTitle})`,
      `- **Mode Periode**: ${tipeLaporan === 'pertengahan' ? 'Pertengahan Bulan' : 'Akhir Bulan'} (Cut-off: ${cutoffDateStr})`,
      `- **Nama File**: \`${stampedName}\` (${pageCount} halaman, ${stat.size} bytes)`,
      `- **Lokasi File**: \`${filePath}\``,
      `- **Salinan Terbaru**: \`${latestPath}\``,
      `- **Link Download Langsung**: ${data.download_url_local}`
    ].join('\n')

    return { data, markdown }
  }

  // Untuk ekspor tabular pertengahan bulan, filter tanggal transaksi <= cutoff
  let effectiveScoped = scoped
  if (tipeLaporan === 'pertengahan' || tanggalLaporan) {
    const targetMIdx = filterBulan ? filterBulan - 1 : new Date().getMonth()
    const cutoffStr = (tanggalLaporan && /^\d{4}-\d{2}-\d{2}$/.test(tanggalLaporan))
      ? tanggalLaporan
      : `${tahunAnggaran}-${String(targetMIdx + 1).padStart(2, '0')}-15`
    effectiveScoped = {
      ...scoped,
      penerimaan: scoped.penerimaan.filter(p => String(p.tanggal || '').slice(0, 10) <= cutoffStr),
      pengeluaran: scoped.pengeluaran.filter(p => String(p.tanggal || '').slice(0, 10) <= cutoffStr)
    }
  }

  if (!tabularReportTypes.includes(jenisLaporan)) {
    throw new Error(`Jenis laporan tabular "${jenisLaporan}" tidak dikenal untuk format ${format}. Gunakan format: "pdf" atau pilih: ${tabularReportTypes.join(', ')}.`)
  }

  // Build data tables per section
  const bkuData = buildBkuRowsForExport(effectiveScoped, filterBulan)
  const ringkasan = computeRingkasanBku(effectiveScoped).data
  const paguData = computePaguDanRealisasi(effectiveScoped, {}).data
  const rekapPajak = getRekapPajak(effectiveScoped, filterBulan ? { bulan: filterBulan } : {}).data
  const pengSearch = searchPengeluaran(effectiveScoped, { bulan: filterBulan || undefined, limit: 200 }).data
  const penSearch = searchPenerimaan(effectiveScoped, { bulan: filterBulan || undefined, limit: 200 }).data

  const ringkasanSheetRows = [
    { INDIKATOR: 'Tahun Anggaran', NILAI: tahunAnggaran },
    { INDIKATOR: 'Unit Kerja', NILAI: ringkasan.unit_kerja },
    { INDIKATOR: 'Periode Laporan', NILAI: filterBulan ? `${bulanLabel} ${tahunAnggaran}` : `Jan - Des ${tahunAnggaran}` },
    { INDIKATOR: 'Pagu DPA Total', NILAI: ringkasan.pagu_dpa },
    { INDIKATOR: 'Realisasi Belanja DPA', NILAI: ringkasan.realisasi_belanja },
    { INDIKATOR: 'Sisa Pagu DPA', NILAI: ringkasan.sisa_pagu },
    { INDIKATOR: 'Persentase Serapan (%)', NILAI: ringkasan.persen_serapan },
    { INDIKATOR: 'Penerimaan UP/GU/TU', NILAI: ringkasan.penerimaan_up_gu_tu },
    { INDIKATOR: 'Pengeluaran GU/UP/TU/KKPD', NILAI: ringkasan.pengeluaran_gu_up_tu },
    { INDIKATOR: 'Saldo Kas Bendahara', NILAI: ringkasan.saldo_kas_bendahara },
    { INDIKATOR: 'Penerimaan LS', NILAI: ringkasan.penerimaan_ls },
    { INDIKATOR: 'Pengeluaran LS', NILAI: ringkasan.pengeluaran_ls },
    { INDIKATOR: 'Pungutan Pajak Total', NILAI: ringkasan.penerimaan_pajak },
    { INDIKATOR: 'Setoran Pajak Total', NILAI: ringkasan.setoran_pajak },
    { INDIKATOR: 'Sisa Pajak Belum Disetor', NILAI: ringkasan.sisa_pajak_belum_setor }
  ]

  const bkuSheetRows = [
    ...bkuData.rows,
    { NO: '', TANGGAL: '', NO_BUKTI: '', KODE_REKENING: '', URAIAN: 'Jumlah Bulan Ini', PENERIMAAN: bkuData.totals.debetIni, PENGELUARAN: bkuData.totals.kreditIni, SALDO: '' },
    { NO: '', TANGGAL: '', NO_BUKTI: '', KODE_REKENING: '', URAIAN: 'Jumlah s.d Bulan Lalu', PENERIMAAN: bkuData.totals.debetLalu, PENGELUARAN: bkuData.totals.kreditLalu, SALDO: '' },
    { NO: '', TANGGAL: '', NO_BUKTI: '', KODE_REKENING: '', URAIAN: 'Jumlah s.d Bulan Ini / Saldo Akhir', PENERIMAAN: bkuData.totals.debetSdIni, PENGELUARAN: bkuData.totals.kreditSdIni, SALDO: bkuData.totals.saldoAkhir }
  ]

  const realisasiSheetRows = []
  for (const sk of paguData.items) {
    realisasiSheetRows.push({
      TINGKAT: 'Sub Kegiatan',
      KODE: sk.kode,
      URAIAN: sk.nama,
      PAGU_DPA: sk.pagu,
      REALISASI: sk.realisasi,
      SISA_PAGU: sk.sisa,
      SERAPAN_PERSEN: sk.persen_serapan
    })
    for (const r of sk.kode_rekening) {
      realisasiSheetRows.push({
        TINGKAT: 'Kode Rekening',
        KODE: r.kode,
        URAIAN: r.uraian,
        PAGU_DPA: r.pagu,
        REALISASI: r.realisasi,
        SISA_PAGU: r.sisa,
        SERAPAN_PERSEN: r.persen_serapan
      })
    }
  }

  const pajakSheetRows = rekapPajak.rincian_per_jenis.map(p => ({
    JENIS_PAJAK: p.jenis,
    PUNGUT: p.pungut,
    SETOR: p.setor,
    SISA_BELUM_SETOR: p.sisa,
    STATUS: p.status,
    JUMLAH_TX_PUNGUT: p.jumlah_transaksi_pungut,
    JUMLAH_TX_SETOR: p.jumlah_transaksi_setor
  }))

  const pengeluaranSheetRows = pengSearch.transaksi.map((t, idx) => ({
    NO: idx + 1,
    TANGGAL: t.tanggal,
    JENIS: t.jenis,
    NO_BUKTI: t.no_bukti,
    SUB_KEGIATAN: t.sub_kegiatan,
    KODE_REKENING: t.kode_rekening,
    KETERANGAN: t.keterangan,
    RINCIAN: t.rincian_uraian,
    JUMLAH: t.jumlah
  }))

  const penerimaanSheetRows = penSearch.transaksi.map((t, idx) => ({
    NO: idx + 1,
    TANGGAL: t.tanggal,
    JENIS: t.jenis,
    NO_REFERENSI: t.nomor_referensi,
    SUB_KEGIATAN: t.sub_kegiatan,
    KETERANGAN: t.keterangan,
    JUMLAH: t.jumlah
  }))

  const sheetsMap = {}
  if (jenisLaporan === 'lengkap') {
    sheetsMap.Ringkasan = ringkasanSheetRows
    sheetsMap.BKU = bkuSheetRows
    sheetsMap.Realisasi_DPA = realisasiSheetRows
    sheetsMap.Buku_Pajak = pajakSheetRows
    sheetsMap.Pengeluaran = pengeluaranSheetRows
    sheetsMap.Penerimaan = penerimaanSheetRows
  } else if (jenisLaporan === 'bku') {
    sheetsMap.BKU = bkuSheetRows
  } else if (jenisLaporan === 'realisasi') {
    sheetsMap.Realisasi_DPA = realisasiSheetRows
  } else if (jenisLaporan === 'pajak') {
    sheetsMap.Buku_Pajak = pajakSheetRows
  } else if (jenisLaporan === 'pengeluaran') {
    sheetsMap.Pengeluaran = pengeluaranSheetRows
  } else if (jenisLaporan === 'penerimaan') {
    sheetsMap.Penerimaan = penerimaanSheetRows
  }

  const now = new Date()
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`
  const baseName = `Laporan_${jenisLaporan}_TA${tahunAnggaran}_${bulanLabel}_${stamp}`
  const fileName = `${baseName}.${format}`
  const filePath = path.join(outputDir, fileName)
  const latestPath = path.join(outputDir, `Laporan_Bendahara_Terbaru.${format}`)

  if (format === 'json') {
    const jsonPayload = JSON.stringify({
      generated_at: now.toISOString(),
      tahun_anggaran: tahunAnggaran,
      periode: bulanLabel,
      jenis_laporan: jenisLaporan,
      sheets: sheetsMap
    }, null, 2)
    fs.writeFileSync(filePath, jsonPayload, 'utf-8')
    fs.writeFileSync(latestPath, jsonPayload, 'utf-8')
  } else if (format === 'csv') {
    const XLSX = loadXlsx()
    const firstSheetName = Object.keys(sheetsMap)[0]
    const ws = XLSX.utils.json_to_sheet(sheetsMap[firstSheetName] || [])
    const csvStr = XLSX.utils.sheet_to_csv(ws)
    fs.writeFileSync(filePath, csvStr, 'utf-8')
    fs.writeFileSync(latestPath, csvStr, 'utf-8')
  } else {
    const XLSX = loadXlsx()
    const wb = XLSX.utils.book_new()
    for (const [sheetName, rows] of Object.entries(sheetsMap)) {
      const safeRows = rows && rows.length > 0 ? rows : [{ Info: 'Tidak ada data pada periode ini' }]
      const ws = XLSX.utils.json_to_sheet(safeRows)
      XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31))
    }
    XLSX.writeFile(wb, filePath)
    XLSX.writeFile(wb, latestPath)
  }

  const stat = fs.statSync(filePath)
  const sheetCounts = Object.fromEntries(Object.entries(sheetsMap).map(([k, v]) => [k, v.length]))

  const data = {
    status: 'EXPORTED',
    jenis_laporan: jenisLaporan,
    format,
    tahun_anggaran: tahunAnggaran,
    periode: bulanLabel,
    file_name: fileName,
    file_path: filePath,
    latest_path: latestPath,
    size_bytes: stat.size,
    sheet_row_counts: sheetCounts,
    bku_saldo_akhir: bkuData.totals.saldoAkhir,
    bku_saldo_akhir_rp: formatRupiah(bkuData.totals.saldoAkhir)
  }

  const markdown = [
    `### Laporan Keuangan Berhasil Diekspor (${format.toUpperCase()})`,
    `- **Jenis Laporan**: ${jenisLaporan} (${bulanLabel} ${tahunAnggaran})`,
    `- **Nama File**: \`${fileName}\``,
    `- **Lokasi File**: \`${filePath}\``,
    `- **Salinan Terbaru**: \`${latestPath}\``,
    `- **Ukuran File**: ${stat.size} bytes`,
    `- **Ringkasan Sheet**: ${Object.entries(sheetCounts).map(([k, v]) => `${k} (${v} baris)`).join(', ')}`
  ].join('\n')

  return { data, markdown }
}

// ─── MCP Tool Definitions (Read, Audit, Report Export & Transaction Input) ────

const MCP_TOOLS = [
  {
    name: 'get_ringkasan_bku',
    description: '[Read-Only] Mengambil ringkasan BKU, Total Pagu DPA, Realisasi Belanja non-pajak, Sisa Pagu, Saldo Kas Bendahara (UP/GU - GU), serta posisi Pungut & Setor Pajak untuk Tahun Anggaran tertentu.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran target (contoh: 2026). Opsional.' }
      }
    }
  },
  {
    name: 'get_pagu_dan_realisasi',
    description: '[Read-Only] Menampilkan rincian Pagu DPA, Realisasi, Sisa Pagu, dan % serapan per Sub Kegiatan dan Kode Rekening (opsional beserta Komponen Belanja).',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        sub_kegiatan_keyword: { type: 'string', description: 'Filter nama atau kode Sub Kegiatan.' },
        kode_rekening: { type: 'string', description: 'Filter kode atau uraian Kode Rekening.' },
        include_komponen: { type: 'boolean', description: 'Sertakan daftar rincian komponen belanja pada setiap rekening.' }
      }
    }
  },
  {
    name: 'check_rak_bulanan',
    description: '[Read-Only] Mengecek batas Rencana Anggaran Kas (RAK) bulanan & akumulatif s.d bulan tertentu dibandingkan dengan realisasi belanja aktual.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        bulan: { type: 'string', description: 'Nama bulan (Januari-Desember) atau nomor bulan (1-12).' },
        sub_kegiatan_keyword: { type: 'string', description: 'Filter Sub Kegiatan spesifik (opsional).' }
      }
    }
  },
  {
    name: 'search_transaksi_pengeluaran',
    description: '[Read-Only] Mencari transaksi pengeluaran belanja berdasarkan kata kunci uraian/rincian/penerima/no bukti, bulan, atau jenis transaksi (GU/UP/TU/LS).',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        keyword: { type: 'string', description: 'Kata kunci pencarian (misal: BBM, ATK, SPPD, honor).' },
        bulan: { type: 'number', description: 'Filter bulan 1..12 (opsional).' },
        jenis: { type: 'string', description: 'Jenis pengeluaran: GU, LS, UP, TU, KKPD (opsional).' },
        sub_kegiatan_id: { type: 'string', description: 'ID Sub Kegiatan (opsional).' },
        limit: { type: 'number', description: 'Maksimum baris hasil (default 50, maks 200).' }
      }
    }
  },
  {
    name: 'get_rincian_item_belanja',
    description: '[Read-Only] Mengambil rincian item barang/jasa per kuitansi (tabel pengeluaran_rincian) lengkap dengan volume, satuan, harga satuan, dan kode rekening.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        keyword: { type: 'string', description: 'Kata kunci item barang/jasa.' },
        sub_kegiatan_id: { type: 'string', description: 'Filter ID Sub Kegiatan (opsional).' },
        kode_rekening_id: { type: 'string', description: 'Filter ID Kode Rekening (opsional).' },
        limit: { type: 'number', description: 'Maksimum jumlah item (default 50, maks 200).' }
      }
    }
  },
  {
    name: 'search_transaksi_penerimaan',
    description: '[Read-Only] Mencari daftar penerimaan kas (SP2D UP/GU/TU/LS) dan pungutan pajak berdasarkan kata kunci, bulan, atau jenis.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        keyword: { type: 'string', description: 'Kata kunci keterangan / No SP2D.' },
        bulan: { type: 'number', description: 'Filter bulan 1..12 (opsional).' },
        jenis: { type: 'string', description: 'Filter jenis penerimaan: UP, GU, TU, LS, Pajak, Pajak LS.' },
        include_pajak: { type: 'boolean', description: 'Sertakan baris pungutan pajak (default: true).' },
        limit: { type: 'number', description: 'Maksimum hasil (default 50).' }
      }
    }
  },
  {
    name: 'get_rekap_pajak',
    description: '[Read-Only] Mengambil rekapitulasi pungutan dan setoran pajak per kategori (PPN, PPh 21, PPh 22, PPh 23, PPh Pasal 4 Ayat 2) beserta sisa pajak belum setor.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        bulan: { type: 'number', description: 'Filter bulan 1..12 (opsional).' },
        jenis_pajak: { type: 'string', description: 'Filter jenis pajak spesifik (misal: PPN, PPh 22).' }
      }
    }
  },
  {
    name: 'audit_keuangan_lengkap',
    description: '[Read-Only Audit] Menjalankan audit diagnostik 6 dimensi (Salah Kode Rekening, Tanpa No. Bukti, Transaksi Ganda, Kewajiban Pajak >= 2 Juta, Overbudget Pagu, dan Saldo Pajak Belum Setor) beserta Skor Kesehatan 0-100.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        kategori_filter: { type: 'string', description: 'Filter kategori/tingkat temuan: CRITICAL, WARNING, Salah Kode Rekening, dll.' }
      }
    }
  },
  {
    name: 'simulate_rencana_belanja',
    description: '[Read-Only Simulasi] Mensimulasikan apakah rencana nominal belanja mencukupi terhadap Sisa Pagu DPA, Sisa RAK s.d bulan terkait, dan Saldo Kas Bendahara tanpa mengubah database.',
    inputSchema: {
      type: 'object',
      properties: {
        nominal: { type: 'number', description: 'Nominal rencana belanja dalam Rupiah (wajib).' },
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' },
        bulan: { type: 'string', description: 'Bulan rencana belanja (Januari-Desember atau 1-12).' },
        sub_kegiatan_keyword: { type: 'string', description: 'Filter Sub Kegiatan target (opsional).' },
        kode_rekening: { type: 'string', description: 'Filter Kode Rekening target (opsional).' }
      },
      required: ['nominal']
    }
  },
  {
    name: 'get_info_instansi_dan_periode',
    description: '[Read-Only] Mengambil profil instansi/SKPD, pejabat penandatangan (KPA, Bendahara, PPK), daftar tahun anggaran, serta status periode bulan BKU yang dikunci.',
    inputSchema: {
      type: 'object',
      properties: {
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran (default: 2026).' }
      }
    }
  },
  {
    name: 'download_laporan_keuangan',
    description: '[Export/Download] Membuat & mengunduh laporan keuangan resmi BendaharaApp dalam format PDF (default) — mendukung laporan Akhir Bulan maupun Pertengahan Bulan (Cut-Off tgl 15 / custom), LPJ Periode, BKU Sub Kegiatan, Varian Bulanan 2, dan bundel Lengkap — serta Excel (.xlsx), CSV, dan JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        jenis_laporan: {
          type: 'string',
          enum: [
            'bku', 'bku_triwulan', 'bku_sub_kegiatan', 'realisasi', 'realisasi_triwulan',
            'lpj', 'lpj_periode', 'pajak', 'bank', 'buku_pembantu_rekening',
            'rekap_bulanan', 'rppua', 'rppua_2', 'rppup', 'rppup_2',
            'register_kas', 'register_kas_2', 'ba_pemeriksaan_kas', 'ba_penutupan_kas',
            'lengkap', 'bku_pertengahan', 'lpj_pertengahan', 'pajak_pertengahan',
            'bank_pertengahan', 'ba_pemeriksaan_kas_pertengahan', 'lengkap_pertengahan',
            'pengeluaran', 'penerimaan'
          ],
          description: 'Jenis laporan resmi yang ingin diunduh (default: bku; gunakan "lpj_periode" untuk LPJ Periode 1 & 2, atau akhiran "_pertengahan" / tipe_laporan: "pertengahan" untuk laporan pertengahan bulan).'
        },
        tahun_anggaran: { type: 'number', description: 'Tahun anggaran target (default: 2026).' },
        bulan: { type: 'string', description: 'Filter bulan (Januari-Desember atau 1-12).' },
        tipe_laporan: { type: 'string', enum: ['akhir', 'pertengahan'], description: 'Mode periode laporan: "akhir" (akhir bulan) atau "pertengahan" (pertengahan bulan s.d tgl 15 / tanggal_laporan).' },
        tanggal_laporan: { type: 'string', description: 'Tanggal batas/cetak laporan khusus format YYYY-MM-DD (misal: 2026-11-15).' },
        format: { type: 'string', enum: ['pdf', 'xlsx', 'csv', 'json'], description: 'Format file keluaran (default: pdf).' },
        output_dir: { type: 'string', description: 'Direktori penyimpanan khusus (opsional, default: folder exports/).' }
      }
    }
  },
  {
    name: 'input_transaksi_penerimaan',
    description: '[Write] Mencatat transaksi penerimaan baru (UP, GU, TU, LS, Pajak, Pajak LS) ke database. Mendukung paket pajak PPN/PPh LS dan opsi langsung_bayar otomatis.',
    inputSchema: {
      type: 'object',
      properties: {
        jenis: { type: 'string', enum: ['UP', 'GU', 'TU', 'LS', 'Pajak', 'Pajak LS'], description: 'Jenis penerimaan (wajib).' },
        tanggal: { type: 'string', description: 'Tanggal transaksi format YYYY-MM-DD (wajib).' },
        jumlah: { type: 'number', description: 'Nominal penerimaan dalam Rupiah > 0 (wajib).' },
        keterangan: { type: 'string', description: 'Uraian / keterangan penerimaan.' },
        nomor_ls: { type: 'string', description: 'Nomor SP2D / Nomor LS / Referensi bukti.' },
        sub_kegiatan_id: { type: 'string', description: 'UUID Sub Kegiatan (wajib untuk LS jika tidak pakai sub_kegiatan_kode).' },
        sub_kegiatan_kode: { type: 'string', description: 'Kode atau kata kunci nama Sub Kegiatan (alternatif sub_kegiatan_id).' },
        kode_rekening_id: { type: 'string', description: 'UUID Kode Rekening (wajib untuk LS jika tidak pakai kode_rekening_kode).' },
        kode_rekening_kode: { type: 'string', description: 'Kode atau uraian Kode Rekening (alternatif kode_rekening_id).' },
        ppn: { type: 'number', description: 'Nominal PPN untuk penerimaan LS (opsional).' },
        pph: { type: 'number', description: 'Nominal PPh untuk penerimaan LS (opsional).' },
        pph_jenis: { type: 'string', description: 'Jenis PPh: PPh 21, PPh 22, PPh 23, PPh Pasal 4 Ayat 2 (default: PPh 23).' },
        langsung_bayar: { type: 'boolean', description: 'Jika true pada LS, otomatis mencatat pengeluaran LS & setoran pajak LS.' }
      },
      required: ['jenis', 'tanggal', 'jumlah']
    }
  },
  {
    name: 'input_transaksi_pengeluaran',
    description: '[Write] Mencatat transaksi pengeluaran belanja baru (GU, UP, TU, KKPD, LS, Pajak, Pajak LS) lengkap dengan rincian item, validasi periode kunci, pagu rekening, RAK bulanan, dan saldo kas.',
    inputSchema: {
      type: 'object',
      properties: {
        jenis: { type: 'string', enum: ['GU', 'UP', 'TU', 'KKPD', 'LS', 'Pajak', 'Pajak LS'], description: 'Jenis pengeluaran (default: GU).' },
        tanggal: { type: 'string', description: 'Tanggal transaksi format YYYY-MM-DD (wajib).' },
        keterangan: { type: 'string', description: 'Uraian utama transaksi pengeluaran (wajib).' },
        jumlah: { type: 'number', description: 'Nominal total pengeluaran (opsional jika mengirim array rincian).' },
        no_bukti: { type: 'string', description: 'Nomor bukti/kuitansi (opsional, otomatis dibuat jika kosong).' },
        sub_kegiatan_id: { type: 'string', description: 'UUID Sub Kegiatan.' },
        sub_kegiatan_kode: { type: 'string', description: 'Kode atau kata kunci Sub Kegiatan.' },
        kode_rekening_id: { type: 'string', description: 'UUID Kode Rekening (wajib untuk non-pajak jika tidak pakai kode_rekening_kode).' },
        kode_rekening_kode: { type: 'string', description: 'Kode atau kata kunci uraian Kode Rekening.' },
        rincian: {
          type: 'array',
          description: 'Daftar rincian item pengeluaran_rincian (opsional).',
          items: {
            type: 'object',
            properties: {
              uraian: { type: 'string' },
              volume: { type: 'string' },
              jumlah: { type: 'number' }
            },
            required: ['uraian', 'jumlah']
          }
        },
        ppn: { type: 'number', description: 'Potongan PPN pendamping (opsional).' },
        pph: { type: 'number', description: 'Potongan PPh pendamping (opsional).' },
        pph_jenis: { type: 'string', description: 'Jenis PPh pendamping (default: PPh 22).' },
        langsung_setor_pajak: { type: 'boolean', description: 'Jika true dan ada ppn/pph, otomatis catat pungutan & setoran pajak.' },
        bypass_rak_check: { type: 'boolean', description: 'Lewati batas RAK bulanan jika disetujui (default: false).' }
      },
      required: ['jenis', 'tanggal', 'keterangan']
    }
  }
]

// ─── MCP Resources & Prompts ──────────────────────────────────────────────────

const MCP_RESOURCES = [
  {
    uri: 'bendahara://summary/current',
    name: 'Ringkasan Keuangan & BKU Saat Ini',
    description: 'Snapshot ringkasan Pagu DPA, Realisasi, Saldo Kas, dan Pajak tahun anggaran berjalan.',
    mimeType: 'application/json'
  },
  {
    uri: 'bendahara://audit/current',
    name: 'Laporan Audit Diagnostik Saat Ini',
    description: 'Hasil audit 6 dimensi beserta Skor Kesehatan Administrasi Keuangan tahun berjalan.',
    mimeType: 'application/json'
  },
  {
    uri: 'bendahara://schema/database',
    name: 'Skema Database & Aturan Akuntansi BendaharaApp',
    description: 'Referensi skema tabel anggaran/transaksi, aturan BKU, dan pemisahan pajak.',
    mimeType: 'text/markdown'
  }
]

const MCP_PROMPTS = [
  {
    name: 'audit-keuangan-menyeluruh',
    description: 'Instruksi terstruktur bagi Hermes AI untuk menjalankan audit kepatuhan SPJ, Pajak, dan Pagu BendaharaApp.',
    arguments: [
      { name: 'tahun_anggaran', description: 'Tahun anggaran yang diaudit (misal 2026)', required: false }
    ]
  },
  {
    name: 'laporan-eksekutif-kepala-uptd',
    description: 'Menyusun ringkasan eksekutif penyerapan anggaran dan posisi kas untuk Pimpinan / Kepala UPTD.',
    arguments: [
      { name: 'tahun_anggaran', description: 'Tahun anggaran laporan', required: false },
      { name: 'bulan', description: 'Bulan posisi laporan (misal November)', required: false }
    ]
  },
  {
    name: 'evaluasi-serapan-rak',
    description: 'Mengevaluasi serapan RAK bulanan dan mendeteksi Sub Kegiatan yang berisiko melampaui atau serapan rendah.',
    arguments: [
      { name: 'bulan', description: 'Bulan evaluasi RAK', required: true },
      { name: 'tahun_anggaran', description: 'Tahun anggaran', required: false }
    ]
  }
]

const SCHEMA_MARKDOWN = `# Skema Database & Aturan Akuntansi BendaharaApp (Read-Only Reference)

## Hierarki Anggaran 5 Tingkat
1. \`program\` (id, kode, nama)
2. \`kegiatan\` (id, program_id, kode, nama)
3. \`sub_kegiatan\` (id, kegiatan_id, kode, nama, tahun_anggaran, total_pagu)
4. \`kode_rekening\` (id, sub_kegiatan_id, kode, uraian, pagu_anggaran, rak_jan..rak_des)
5. \`komponen_belanja\` (id, kode_rekening_id, kode, nama, spesifikasi, volume, satuan, harga_satuan, total)

## Transaksi Kas & Pajak
- \`penerimaan\` (tanggal, jenis: UP/GU/TU/LS/Pajak/Pajak LS, jumlah, no_sp2d, nomor_ls, sub_kegiatan_id, kode_rekening_id, keterangan, deleted_at)
- \`pengeluaran\` (tanggal, jenis: GU/UP/TU/KKPD/LS/Pajak/Pajak LS, jumlah, no_bukti, nomor_ls, sub_kegiatan_id, kode_rekening_id, penerima, keterangan, deleted_at)
- \`pengeluaran_rincian\` (pengeluaran_id, uraian, volume, satuan, harga_satuan, total)
- \`periode_kunci\` (tahun, bulan, locked_by, catatan)

## Aturan Integritas BKU & Pajak
- **Realisasi Belanja DPA**: Hanya menjumlahkan baris \`pengeluaran\` aktif (\`deleted_at IS NULL\`) dengan \`jenis NOT IN ('Pajak', 'Pajak LS')\`.
- **Saldo Kas Bendahara**: \`SUM(penerimaan UP/GU/TU) - SUM(pengeluaran GU/UP/TU/KKPD)\`. Transaksi \`LS\` dan \`Pajak\` tidak mengubah sisa kas tunai UP/GU.
- **Posisi Pajak**: Membandingkan seluruh pungutan (\`penerimaan.jenis IN ('Pajak', 'Pajak LS')\`) terhadap setoran (\`pengeluaran.jenis IN ('Pajak', 'Pajak LS')\`).
`

// ─── Tool & JSON-RPC Dispatcher ───────────────────────────────────────────────

async function executeMcpTool(name, args = {}, customProvider = null) {
  const toolExists = MCP_TOOLS.some(t => t.name === name)
  if (!toolExists) {
    throw new Error(`Tool "${name}" tidak tersedia. Server ini menyediakan ${MCP_TOOLS.length} tools.`)
  }

  const dataset = await resolveDataset(customProvider)
  const targetTahun = getTargetTahun(args)
  const scoped = scopeByYear(dataset, targetTahun)

  const writeTools = ['input_transaksi_penerimaan', 'input_transaksi_pengeluaran']
  const exportTools = ['download_laporan_keuangan']
  const toolMode = writeTools.includes(name)
    ? 'WRITE_TRANSACTION'
    : exportTools.includes(name)
      ? 'EXPORT_REPORT'
      : 'READ_ONLY_AUDIT'

  let result
  switch (name) {
    case 'get_ringkasan_bku':
      result = computeRingkasanBku(scoped)
      break
    case 'get_pagu_dan_realisasi':
      result = computePaguDanRealisasi(scoped, args)
      break
    case 'check_rak_bulanan':
      result = computeRakBulanan(scoped, args)
      break
    case 'search_transaksi_pengeluaran':
      result = searchPengeluaran(scoped, args)
      break
    case 'get_rincian_item_belanja':
      result = getRincianItemBelanja(scoped, args)
      break
    case 'search_transaksi_penerimaan':
      result = searchPenerimaan(scoped, args)
      break
    case 'get_rekap_pajak':
      result = getRekapPajak(scoped, args)
      break
    case 'audit_keuangan_lengkap':
      result = runFinancialAudit(scoped, args)
      break
    case 'simulate_rencana_belanja':
      result = simulateRencanaBelanja(scoped, args)
      break
    case 'get_info_instansi_dan_periode':
      result = getInfoInstansiDanPeriode(scoped)
      break
    case 'download_laporan_keuangan':
      result = downloadLaporanKeuangan(scoped, args)
      break
    case 'input_transaksi_penerimaan':
      result = await inputTransaksiPenerimaan(scoped, dataset, args, customProvider)
      break
    case 'input_transaksi_pengeluaran':
      result = await inputTransaksiPengeluaran(scoped, dataset, args, customProvider)
      break
    default:
      throw new Error(`Tool "${name}" belum diimplementasikan.`)
  }

  return {
    tool: name,
    mode: toolMode,
    source: dataset._source || 'supabase',
    warning: dataset._warning || null,
    ...result
  }
}

async function readMcpResource(uri, customProvider = null) {
  if (uri === 'bendahara://schema/database') {
    return {
      contents: [{ uri, mimeType: 'text/markdown', text: SCHEMA_MARKDOWN }]
    }
  }

  const dataset = await resolveDataset(customProvider)
  const scoped = scopeByYear(dataset, getTargetTahun())

  if (uri === 'bendahara://summary/current') {
    const res = computeRingkasanBku(scoped)
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(res.data, null, 2) }]
    }
  }
  if (uri === 'bendahara://audit/current') {
    const res = runFinancialAudit(scoped)
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(res.data, null, 2) }]
    }
  }

  throw new Error(`Resource "${uri}" tidak ditemukan.`)
}

function getMcpPrompt(name, args = {}) {
  const tahun = getTargetTahun(args)
  const bulan = args.bulan || BULAN_NAMES[new Date().getMonth()]

  if (name === 'audit-keuangan-menyeluruh') {
    return {
      description: 'Audit Kepatuhan Administrasi Keuangan BendaharaApp',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Lakukan audit kepatuhan keuangan BendaharaApp Tahun Anggaran ${tahun} secara menyeluruh menggunakan tool read-only yang tersedia: 1) Panggil get_ringkasan_bku, 2) Panggil get_rekap_pajak, 3) Panggil audit_keuangan_lengkap. Sajikan Skor Kesehatan, temuan KRITIS/PERINGATAN beserta nomor bukti dan langkah koreksi yang konkret untuk Bendahara.`
          }
        }
      ]
    }
  }

  if (name === 'laporan-eksekutif-kepala-uptd') {
    return {
      description: 'Laporan Eksekutif Penyerapan Anggaran untuk Pimpinan',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Susun ringkasan eksekutif realisasi anggaran dan posisi kas Tahun Anggaran ${tahun} s.d bulan ${bulan} dengan memanggil get_ringkasan_bku, get_pagu_dan_realisasi, dan check_rak_bulanan. Format dalam bahasa dinas yang ringkas, akurat, dan siap dilaporkan ke Kepala UPTD.`
          }
        }
      ]
    }
  }

  if (name === 'evaluasi-serapan-rak') {
    return {
      description: 'Evaluasi Serapan Rencana Anggaran Kas (RAK)',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Evaluasi realisasi RAK s.d bulan ${bulan} Tahun Anggaran ${tahun} dengan memanggil check_rak_bulanan dan get_pagu_dan_realisasi. Identifikasi sub kegiatan yang serapannya melebihi target RAK atau masih terlalu rendah.`
          }
        }
      ]
    }
  }

  throw new Error(`Prompt "${name}" tidak ditemukan.`)
}

async function handleJsonRpcRequest(rpcRequest, customProvider = null) {
  if (!rpcRequest || typeof rpcRequest !== 'object') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' }
    }
  }

  const { id, method, params = {} } = rpcRequest

  // JSON-RPC notifications (no id) do not require a response unless malformed
  const isNotification = id === undefined || id === null

  try {
    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params?.protocolVersion || MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false }
            },
            serverInfo: {
              name: SERVER_NAME,
              version: SERVER_VERSION
            },
            instructions: 'Server MCP BendaharaApp (Read, Audit, Report Export & Transaction Input). Gunakan tools untuk membaca BKU, Pagu DPA, RAK, pajak, audit keuangan, mengekspor/download laporan (.xlsx/.csv/.json), serta menginput transaksi penerimaan dan pengeluaran.'
          }
        }

      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} }

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOLS }
        }

      case 'tools/call': {
        const toolName = params?.name
        const toolArgs = params?.arguments || {}
        const exec = await executeMcpTool(toolName, toolArgs, customProvider)
        const textOutput = `${exec.markdown}\n\n\`\`\`json\n${JSON.stringify(exec.data, null, 2)}\n\`\`\``
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: textOutput }],
            structuredContent: exec.data,
            isError: false
          }
        }
      }

      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { resources: MCP_RESOURCES }
        }

      case 'resources/read': {
        const resContent = await readMcpResource(params?.uri, customProvider)
        return {
          jsonrpc: '2.0',
          id,
          result: resContent
        }
      }

      case 'prompts/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { prompts: MCP_PROMPTS }
        }

      case 'prompts/get': {
        const promptResult = getMcpPrompt(params?.name, params?.arguments || {})
        return {
          jsonrpc: '2.0',
          id,
          result: promptResult
        }
      }

      default:
        if (isNotification) return null
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` }
        }
    }
  } catch (err) {
    if (method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `Error: ${err.message}` }],
          isError: true
        }
      }
    }
    if (isNotification) return null
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err.message || 'Internal server error' }
    }
  }
}

module.exports = {
  SERVER_NAME,
  SERVER_VERSION,
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  MCP_RESOURCES,
  MCP_PROMPTS,
  formatRupiah,
  executeMcpTool,
  readMcpResource,
  getMcpPrompt,
  handleJsonRpcRequest,
  normalizeSnapshotData,
  resolveDataset
}
