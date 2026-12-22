import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, it, expect } from 'vitest'
import mcpCore from '../../mcp-server/core.js'

const {
  MCP_TOOLS,
  MCP_RESOURCES,
  MCP_PROMPTS,
  executeMcpTool,
  handleJsonRpcRequest
} = mcpCore

const mockSnapshotDataset = {
  tables: {
    program: [
      { id: 'prog-1', kode: '01', nama: 'Program Pengelolaan Pendapatan Daerah' }
    ],
    kegiatan: [
      { id: 'keg-1', program_id: 'prog-1', kode: '01.01', nama: 'Kegiatan Pelayanan Pajak Daerah' }
    ],
    sub_kegiatan: [
      {
        id: 'sk-1',
        kegiatan_id: 'keg-1',
        kode: '01.01.01',
        nama: 'Operasional Kantor Samsat',
        tahun_anggaran: 2026,
        total_pagu: 15000000
      }
    ],
    kode_rekening: [
      {
        id: 'rek-bbm',
        sub_kegiatan_id: 'sk-1',
        kode: '5.1.02.01.01.0004',
        uraian: 'Belanja Bahan-Bahan Bakar dan Pelumas',
        pagu_anggaran: 5000000,
        rak_jan: 1000000,
        rak_feb: 1000000,
        rak_mar: 1000000
      },
      {
        id: 'rek-atk',
        sub_kegiatan_id: 'sk-1',
        kode: '5.1.02.01.01.0024',
        uraian: 'Belanja Alat/Bahan untuk Kegiatan Kantor-Alat Tulis Kantor',
        pagu_anggaran: 10000000,
        rak_jan: 2000000,
        rak_feb: 2000000,
        rak_mar: 2000000
      }
    ],
    komponen_belanja: [
      {
        id: 'komp-1',
        kode_rekening_id: 'rek-atk',
        kode: 'KMP-01',
        nama: 'Kertas HVS A4',
        spesifikasi: '70 gsm',
        volume: 50,
        satuan: 'Rim',
        harga_satuan: 60000,
        total: 3000000
      }
    ],
    penerimaan: [
      {
        id: 'pen-1',
        tanggal: '2026-01-10',
        jenis: 'UP',
        no_sp2d: '001/SP2D-UP/2026',
        keterangan: 'Penerimaan Uang Persediaan',
        jumlah: 10000000,
        sub_kegiatan_id: 'sk-1'
      },
      {
        id: 'pen-2',
        tanggal: '2026-02-15',
        jenis: 'LS',
        nomor_ls: '002/SP2D-LS/2026',
        keterangan: 'SP2D LS Pengadaan ATK',
        jumlah: 4000000,
        sub_kegiatan_id: 'sk-1',
        kode_rekening_id: 'rek-atk'
      },
      {
        id: 'pen-tax-1',
        tanggal: '2026-02-15',
        jenis: 'Pajak LS',
        nomor_ls: '002/SP2D-LS/2026',
        keterangan: 'Terima PPN 11% LS ATK',
        jumlah: 440000
      },
      {
        id: 'pen-tax-2',
        tanggal: '2026-02-20',
        jenis: 'Pajak',
        keterangan: 'Terima PPh 22 Pembelian BBM',
        jumlah: 150000
      }
    ],
    pengeluaran: [
      {
        id: 'peng-1',
        tanggal: '2026-01-20',
        jenis: 'GU',
        no_bukti: '001/GU/2026',
        keterangan: 'Pembelian BBM Pertamax Kendaraan Dinas',
        penerima: 'SPBU Sukaraja',
        jumlah: 1500000,
        sub_kegiatan_id: 'sk-1',
        kode_rekening_id: 'rek-bbm'
      },
      {
        id: 'peng-2',
        tanggal: '2026-02-15',
        jenis: 'LS',
        nomor_ls: '002/SP2D-LS/2026',
        keterangan: 'Belanja Kertas HVS dan Toner',
        penerima: 'CV Jaya Abadi',
        jumlah: 4000000,
        sub_kegiatan_id: 'sk-1',
        kode_rekening_id: 'rek-atk'
      },
      {
        id: 'peng-3',
        tanggal: '2026-02-21',
        jenis: 'GU',
        no_bukti: '',
        keterangan: 'Pembelian Bensin Solar Operasional (Salah Rekening)',
        penerima: 'SPBU Tasik',
        jumlah: 800000,
        sub_kegiatan_id: 'sk-1',
        kode_rekening_id: 'rek-atk' // Misallocated BBM into ATK!
      },
      {
        id: 'peng-tax-1',
        tanggal: '2026-02-15',
        jenis: 'Pajak LS',
        nomor_ls: '002/SP2D-LS/2026',
        keterangan: 'Disetor PPN 11% LS ATK',
        jumlah: 440000
      },
      {
        id: 'peng-deleted',
        tanggal: '2026-02-25',
        jenis: 'GU',
        no_bukti: '999/DEL',
        keterangan: 'Transaksi Dihapus',
        jumlah: 9999999,
        sub_kegiatan_id: 'sk-1',
        kode_rekening_id: 'rek-atk',
        deleted_at: '2026-02-26T00:00:00Z'
      }
    ],
    pengeluaran_rincian: [
      {
        id: 'rc-1',
        pengeluaran_id: 'peng-1',
        uraian: 'Pertamax Kendaraan Operasional',
        volume: 100,
        satuan: 'Liter',
        harga_satuan: 15000,
        total: 1500000
      },
      {
        id: 'rc-2',
        pengeluaran_id: 'peng-2',
        uraian: 'Kertas HVS A4 70gr',
        volume: 50,
        satuan: 'Rim',
        harga_satuan: 80000,
        total: 4000000
      }
    ],
    periode_kunci: [
      { id: 'pk-1', tahun: 2026, bulan: 1, locked_by: 'admin', catatan: 'BKU Januari Final' }
    ],
    settings: [
      {
        id: 'global',
        data: {
          unit_kerja: 'P3DW Kab. Tasikmalaya',
          nama_skpd: 'BAPENDA Prov. Jawa Barat',
          kpa_nama: 'Kepala UPTD',
          bendahara_nama: 'Bendahara Pengeluaran',
          daftar_tahun_anggaran: [2025, 2026]
        }
      }
    ]
  }
}

const testProvider = () => mockSnapshotDataset

describe('BendaharaApp Read-Only & Audit MCP Server', () => {
  it('exposes 13 tools (10 read/audit + 1 report export + 2 transaction inputs)', () => {
    expect(MCP_TOOLS).toHaveLength(13)
    const names = MCP_TOOLS.map(t => t.name)
    expect(names).toContain('get_ringkasan_bku')
    expect(names).toContain('audit_keuangan_lengkap')
    expect(names).toContain('get_rekap_pajak')
    expect(names).toContain('simulate_rencana_belanja')
    expect(names).toContain('download_laporan_keuangan')
    expect(names).toContain('input_transaksi_penerimaan')
    expect(names).toContain('input_transaksi_pengeluaran')
  })

  it('computes ringkasan BKU accurately while excluding deleted and tax rows from realization', async () => {
    const res = await executeMcpTool('get_ringkasan_bku', { tahun_anggaran: 2026 }, testProvider)
    expect(res.mode).toBe('READ_ONLY_AUDIT')
    expect(res.data.pagu_dpa).toBe(15000000)
    expect(res.data.realisasi_belanja).toBe(6300000) // 1.5jt + 4jt + 0.8jt (deleted & tax excluded)
    expect(res.data.sisa_pagu).toBe(8700000)
    expect(res.data.saldo_kas_bendahara).toBe(7700000) // 10jt UP - (1.5jt + 0.8jt) GU
    expect(res.data.penerimaan_pajak).toBe(590000) // 440rb + 150rb
    expect(res.data.setoran_pajak).toBe(440000)
    expect(res.data.sisa_pajak_belum_setor).toBe(150000)
  })

  it('returns pagu dan realisasi with komponen_belanja when requested', async () => {
    const res = await executeMcpTool('get_pagu_dan_realisasi', {
      tahun_anggaran: 2026,
      include_komponen: true
    }, testProvider)
    expect(res.data.items).toHaveLength(1)
    const atkRek = res.data.items[0].kode_rekening.find(r => r.id === 'rek-atk')
    expect(atkRek.realisasi).toBe(4800000)
    expect(atkRek.komponen_belanja).toHaveLength(1)
    expect(atkRek.komponen_belanja[0].nama).toBe('Kertas HVS A4')
  })

  it('checks RAK bulanan akumulatif accurately', async () => {
    const res = await executeMcpTool('check_rak_bulanan', {
      tahun_anggaran: 2026,
      bulan: 'Februari'
    }, testProvider)
    expect(res.data.bulan).toBe('Februari')
    expect(res.data.total_rak_akumulatif).toBe(6000000) // Jan (1+2) + Feb (1+2)
    expect(res.data.total_realisasi_sd_bulan).toBe(6300000)
    expect(res.data.status).toBe('MELEBIHI_RAK')
  })

  it('searches pengeluaran and item-level rincian accurately', async () => {
    const pengRes = await executeMcpTool('search_transaksi_pengeluaran', {
      tahun_anggaran: 2026,
      keyword: 'Pertamax'
    }, testProvider)
    expect(pengRes.data.total_transaksi).toBe(1)
    expect(pengRes.data.total_nominal).toBe(1500000)

    const itemRes = await executeMcpTool('get_rincian_item_belanja', {
      tahun_anggaran: 2026,
      keyword: 'Kertas'
    }, testProvider)
    expect(itemRes.data.total_item).toBe(1)
    expect(itemRes.data.items[0].volume).toBe(50)
  })

  it('categorizes tax collections and payments accurately including Disetor prefix', async () => {
    const taxRes = await executeMcpTool('get_rekap_pajak', { tahun_anggaran: 2026 }, testProvider)
    const ppn = taxRes.data.rincian_per_jenis.find(x => x.jenis === 'PPN')
    const pph22 = taxRes.data.rincian_per_jenis.find(x => x.jenis === 'PPh 22')
    expect(ppn.pungut).toBe(440000)
    expect(ppn.setor).toBe(440000)
    expect(ppn.status).toBe('LUNAS')
    expect(pph22.pungut).toBe(150000)
    expect(pph22.setor).toBe(0)
    expect(pph22.status).toBe('BELUM_DISETOR')
  })

  it('runs 6-dimension audit and detects misallocated account, missing no_bukti, and unpaid tax', async () => {
    const auditRes = await executeMcpTool('audit_keuangan_lengkap', { tahun_anggaran: 2026 }, testProvider)
    const categories = auditRes.data.findings.map(f => f.kategori)
    expect(categories).toContain('Salah Kode Rekening')
    expect(categories).toContain('Tanpa Nomor Bukti / SPJ')
    expect(categories).toContain('Pajak Belum Disetor')
    expect(auditRes.data.health_score).toBeLessThan(100)
  })

  it('simulates planned expenditure without mutating state', async () => {
    const simRes = await executeMcpTool('simulate_rencana_belanja', {
      tahun_anggaran: 2026,
      bulan: 'Maret',
      nominal: 2000000
    }, testProvider)
    expect(simRes.data.cukup_pagu_dpa).toBe(true)
    expect(simRes.data.status_simulasi).toBe('LAYAK_EKSEKUSI')
  })

  it('handles full MCP JSON-RPC 2.0 lifecycle (initialize, tools/list, tools/call, resources, prompts)', async () => {
    const initResp = await handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' }
    }, testProvider)
    expect(initResp.result.serverInfo.name).toBe('bendahara-mcp-server')

    const toolsResp = await handleJsonRpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, testProvider)
    expect(toolsResp.result.tools).toHaveLength(13)

    const callResp = await handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_info_instansi_dan_periode', arguments: { tahun_anggaran: 2026 } }
    }, testProvider)
    expect(callResp.result.isError).toBe(false)
    expect(callResp.result.structuredContent.instansi.unit_kerja).toBe('P3DW Kab. Tasikmalaya')
    expect(callResp.result.structuredContent.periode_bku_terkunci).toHaveLength(1)

    const resList = await handleJsonRpcRequest({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, testProvider)
    expect(resList.result.resources).toHaveLength(MCP_RESOURCES.length)

    const resRead = await handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'bendahara://schema/database' }
    }, testProvider)
    expect(resRead.result.contents[0].text).toContain('Hierarki Anggaran 5 Tingkat')

    const promptsList = await handleJsonRpcRequest({ jsonrpc: '2.0', id: 6, method: 'prompts/list' }, testProvider)
    expect(promptsList.result.prompts).toHaveLength(MCP_PROMPTS.length)

    const promptGet = await handleJsonRpcRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'prompts/get',
      params: { name: 'audit-keuangan-menyeluruh', arguments: { tahun_anggaran: 2026 } }
    }, testProvider)
    expect(promptGet.result.messages[0].content.text).toContain('audit_keuangan_lengkap')
  })

  it('inputs penerimaan (including LS with tax + langsung_bayar) and blocks locked months', async () => {
    const inserted = { penerimaan: [], pengeluaran: [], pengeluaran_rincian: [] }
    const writeProvider = {
      getData: () => mockSnapshotDataset,
      onInsert: (table, rows) => {
        const withIds = rows.map((r, i) => ({ id: `${table}-new-${inserted[table].length + i + 1}`, ...r }))
        inserted[table].push(...withIds)
        return withIds
      }
    }

    // Bulan 1 dikunci di mockSnapshotDataset.tables.periode_kunci
    await expect(executeMcpTool('input_transaksi_penerimaan', {
      jenis: 'GU',
      tanggal: '2026-01-15',
      jumlah: 500000,
      keterangan: 'Harus ditolak karena Januari dikunci'
    }, writeProvider)).rejects.toThrow(/dikunci/i)

    // Bulan 3 terbuka, input LS dengan PPN & langsung_bayar
    const res = await executeMcpTool('input_transaksi_penerimaan', {
      jenis: 'LS',
      tanggal: '2026-03-10',
      jumlah: 2000000,
      nomor_ls: 'SP2D-LS-099',
      kode_rekening_kode: '5.1.02.01.01.0024',
      keterangan: 'Belanja Cetak Dokumen',
      ppn: 220000,
      langsung_bayar: true
    }, writeProvider)

    expect(res.mode).toBe('WRITE_TRANSACTION')
    expect(res.data.status).toBe('SAVED')
    expect(inserted.penerimaan).toHaveLength(2) // LS utama + PPN LS
    expect(inserted.pengeluaran).toHaveLength(2) // Belanja LS + Setoran PPN LS
    expect(inserted.pengeluaran_rincian).toHaveLength(2)
  })

  it('inputs pengeluaran with rincian & kode_rekening resolution and enforces pagu guardrail', async () => {
    const inserted = { penerimaan: [], pengeluaran: [], pengeluaran_rincian: [] }
    const writeProvider = {
      getData: () => mockSnapshotDataset,
      onInsert: (table, rows) => {
        const withIds = rows.map((r, i) => ({ id: `${table}-new-${inserted[table].length + i + 1}`, ...r }))
        inserted[table].push(...withIds)
        return withIds
      }
    }

    // Melebihi sisa pagu rekening BBM (pagu 5jt - realisasi 1.5jt = sisa 3.5jt)
    await expect(executeMcpTool('input_transaksi_pengeluaran', {
      jenis: 'GU',
      tanggal: '2026-03-12',
      keterangan: 'Beli BBM Overbudget',
      kode_rekening_kode: '5.1.02.01.01.0004',
      jumlah: 4000000,
      bypass_rak_check: true
    }, writeProvider)).rejects.toThrow(/melebihi sisa pagu/i)

    // Pengeluaran valid dengan rincian & pajak pendamping
    const res = await executeMcpTool('input_transaksi_pengeluaran', {
      jenis: 'GU',
      tanggal: '2026-03-12',
      keterangan: 'Pembelian BBM Kendaraan Operasional',
      kode_rekening_kode: '5.1.02.01.01.0004',
      rincian: [
        { uraian: 'Pertamax Kendaraan A', volume: '50 Liter', jumlah: 600000 },
        { uraian: 'Pertamax Kendaraan B', volume: '40 Liter', jumlah: 400000 }
      ],
      bypass_rak_check: true
    }, writeProvider)

    expect(res.mode).toBe('WRITE_TRANSACTION')
    expect(res.data.jumlah).toBe(1000000)
    expect(res.data.sisa_pagu_rekening_sesudah).toBe(2500000)
    expect(inserted.pengeluaran).toHaveLength(1)
    expect(inserted.pengeluaran_rincian).toHaveLength(2)
  })

  it('exports/downloads financial report (.xlsx, .csv, .json) to disk', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bendahara-mcp-export-'))
    try {
      const resXlsx = await executeMcpTool('download_laporan_keuangan', {
        jenis_laporan: 'lengkap',
        tahun_anggaran: 2026,
        bulan: 'Februari',
        format: 'xlsx',
        output_dir: tmpDir
      }, testProvider)

      expect(resXlsx.mode).toBe('EXPORT_REPORT')
      expect(resXlsx.data.status).toBe('EXPORTED')
      expect(fs.existsSync(resXlsx.data.file_path)).toBe(true)
      expect(resXlsx.data.size_bytes).toBeGreaterThan(0)
      expect(Object.keys(resXlsx.data.sheet_row_counts)).toEqual([
        'Ringkasan', 'BKU', 'Realisasi_DPA', 'Buku_Pajak', 'Pengeluaran', 'Penerimaan'
      ])

      const resCsv = await executeMcpTool('download_laporan_keuangan', {
        jenis_laporan: 'bku',
        tahun_anggaran: 2026,
        format: 'csv',
        output_dir: tmpDir
      }, testProvider)
      expect(fs.existsSync(resCsv.data.file_path)).toBe(true)

      // Official PDF Reports (BKU, Realisasi, LPJ, LPJ Periode, BKU SubKeg, Pajak, RPPUP, BA Kas, Bundel Lengkap)
      const pdfJenisList = ['bku', 'bku_sub_kegiatan', 'realisasi', 'lpj', 'lpj_periode', 'pajak', 'rppup', 'ba_pemeriksaan_kas', 'lengkap']
      for (const jenis of pdfJenisList) {
        const resPdf = await executeMcpTool('download_laporan_keuangan', {
          jenis_laporan: jenis,
          tahun_anggaran: 2026,
          bulan: 'Februari',
          output_dir: tmpDir
        }, testProvider)
        expect(resPdf.mode).toBe('EXPORT_REPORT')
        expect(resPdf.data.format).toBe('pdf')
        expect(resPdf.data.page_count).toBeGreaterThanOrEqual(1)
        const buf = fs.readFileSync(resPdf.data.file_path)
        expect(buf.slice(0, 5).toString('ascii')).toBe('%PDF-')
      }

      // Mid-month report (Pertengahan Bulan, cut-off tanggal 15)
      const resMid = await executeMcpTool('download_laporan_keuangan', {
        jenis_laporan: 'bku_pertengahan',
        tahun_anggaran: 2026,
        bulan: 'Februari',
        output_dir: tmpDir
      }, testProvider)
      expect(resMid.data.tipe_laporan).toBe('pertengahan')
      expect(resMid.data.cutoff_date).toBe('2026-02-15')
      expect(fs.existsSync(resMid.data.file_path)).toBe(true)

      const resMidCustom = await executeMcpTool('download_laporan_keuangan', {
        jenis_laporan: 'ba_pemeriksaan_kas',
        tahun_anggaran: 2026,
        bulan: 'Februari',
        tipe_laporan: 'pertengahan',
        tanggal_laporan: '2026-02-15',
        output_dir: tmpDir
      }, testProvider)
      expect(resMidCustom.data.tipe_laporan).toBe('pertengahan')
      expect(resMidCustom.data.cutoff_date).toBe('2026-02-15')
      expect(fs.existsSync(resMidCustom.data.file_path)).toBe(true)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
