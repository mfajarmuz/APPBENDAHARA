/**
 * mcp-server/pdfGenerator.js
 * Generator Laporan PDF Resmi BendaharaApp (Identik dengan modul src/lib/pdf/*.js)
 * Mendukung mode Akhir Bulan, Laporan Pertengahan Bulan (Cut-Off Tanggal 15 / Custom),
 * LPJ Periode (Periode ke 1 & Periode ke 2), BKU Sub Kegiatan, dan Varian Bulanan 2.
 */

const fs = require('fs')
const path = require('path')

const DEFAULT_SETTINGS = {
  unit_kerja_kode: '5.02.0.00.0.00.02.0016',
  unit_kerja: 'UPTD PUSAT PENGELOLAAN PENDAPATAN DAERAH WILAYAH KABUPATEN TASIKMALAYA',
  kpa_nama: 'ECEP SUGIARTO, SE, M.A.B',
  kpa_nip: '19680406 199703 1 002',
  kpa_jabatan: 'Kuasa Pengguna Anggaran',
  bp_nama: 'JUNAEDI SUKARYADI, S.E., M.M',
  bp_nip: '19770728 200604 1 004',
  bp_jabatan: 'Bendahara Pengeluaran',
  bpp_nama: 'YADIN HERYADIN, SE',
  bpp_nip: '19711128 200801 1 001',
  bpp_jabatan: 'Bendahara Pengeluaran Pembantu',
  pptk_nama: 'Drs. CASMITA, M.Pd',
  pptk_nip: '19680211 199403 1 005',
  pptk_jabatan: 'Pejabat Pelaksana Teknis Kegiatan',
  lokasi: 'Sukaraja',
  lokasi_wilayah: 'KABUPATEN TASIKMALAYA',
  alamat_kantor: 'Jalan Raya Cikatomas Sukaraja Telepon (0265) 565149',
  fax_email: 'Faksimil : (0265) 566917 E-mail : p3dwkabtsm@gmail.com',
  kode_pos_line: 'Kabupaten Tasikmalaya – 46183'
}

const BULAN_UPPER = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER'
]

const BULAN_TITLE = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]

const PARENT_REK_DICT = {
  '5': 'BELANJA DAERAH',
  '5.1': 'BELANJA OPERASI',
  '5.1.02': 'Belanja Barang dan Jasa',
  '5.1.02.01': 'Belanja Barang',
  '5.1.02.01.001': 'Belanja Barang Pakai Habis',
  '5.1.02.02': 'Belanja Jasa',
  '5.1.02.02.001': 'Belanja Jasa Kantor',
  '5.1.02.02.004': 'Belanja Jasa Iklan/Reklame, Film, dan Pemotretan',
  '5.1.02.02.005': 'Belanja Jasa Konsultansi',
  '5.1.02.02.008': 'Belanja Jasa Konsultansi Konstruksi',
  '5.1.02.03': 'Belanja Pemeliharaan',
  '5.1.02.03.002': 'Belanja Pemeliharaan Peralatan dan Mesin',
  '5.1.02.03.003': 'Belanja Pemeliharaan Gedung dan Bangunan',
  '5.1.02.04': 'Belanja Perjalanan Dinas',
  '5.1.02.04.001': 'Belanja Perjalanan Dinas Dalam Negeri',
  '5.2': 'BELANJA MODAL',
  '5.2.02': 'Belanja Modal Peralatan dan Mesin',
  '5.2.02.05': 'Belanja Modal Alat Kantor dan Rumah Tangga',
  '5.2.02.05.002': 'Belanja Modal Alat Rumah Tangga'
}

function loadJsPdf() {
  let jspdfMod, autoTableMod
  try {
    jspdfMod = require('jspdf')
  } catch (_) {
    jspdfMod = require(path.join(__dirname, '..', 'node_modules', 'jspdf'))
  }
  try {
    autoTableMod = require('jspdf-autotable')
  } catch (_) {
    autoTableMod = require(path.join(__dirname, '..', 'node_modules', 'jspdf-autotable'))
  }

  const jsPDF = jspdfMod.jsPDF || jspdfMod.default || jspdfMod
  const autoTable = autoTableMod.default || autoTableMod
  return { jsPDF, autoTable }
}

function loadLogoJabarBase64() {
  const candidates = [
    path.join(__dirname, '..', 'src', 'assets', 'logo-jabar.png'),
    path.join(__dirname, 'logo-jabar.png')
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const buf = fs.readFileSync(p)
        return `data:image/png;base64,${buf.toString('base64')}`
      } catch (_) {}
    }
  }
  return ''
}

function formatRupiah(amount) {
  const num = Number(amount) || 0
  const isNeg = num < 0
  const formatted = new Intl.NumberFormat('id-ID').format(Math.abs(Math.round(num)))
  return `${isNeg ? '-' : ''}Rp ${formatted}`
}

function stripRp(amount) {
  return formatRupiah(amount).replace('Rp', '').trim()
}

function formatTanggal(dateStr) {
  if (!dateStr) return '-'
  const parts = String(dateStr).slice(0, 10).split('-')
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`
  }
  return String(dateStr)
}

function toYYYYMMDD(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function terbilang(angka) {
  const n = Math.floor(Math.abs(Number(angka) || 0))
  const huruf = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas']
  if (n < 12) return huruf[n]
  if (n < 20) return `${terbilang(n - 10)} Belas`
  if (n < 100) return `${terbilang(Math.floor(n / 10))} Puluh${n % 10 ? ` ${terbilang(n % 10)}` : ''}`
  if (n < 200) return `Seratus${n - 100 ? ` ${terbilang(n - 100)}` : ''}`
  if (n < 1000) return `${terbilang(Math.floor(n / 100))} Ratus${n % 100 ? ` ${terbilang(n % 100)}` : ''}`
  if (n < 2000) return `Seribu${n - 1000 ? ` ${terbilang(n - 1000)}` : ''}`
  if (n < 1000000) return `${terbilang(Math.floor(n / 1000))} Ribu${n % 1000 ? ` ${terbilang(n % 1000)}` : ''}`
  if (n < 1000000000) return `${terbilang(Math.floor(n / 1000000))} Juta${n % 1000000 ? ` ${terbilang(n % 1000000)}` : ''}`
  return String(n)
}

function romanize(num) {
  const lookup = { M: 1000, CM: 900, D: 500, CD: 400, C: 100, XC: 90, L: 50, XL: 40, X: 10, IX: 9, V: 5, IV: 4, I: 1 }
  let roman = ''
  let n = num
  for (const i in lookup) {
    while (n >= lookup[i]) {
      roman += i
      n -= lookup[i]
    }
  }
  return roman
}

function mergeSettings(rawSettings = {}) {
  return { ...DEFAULT_SETTINGS, ...(rawSettings || {}) }
}

function getMonthIndexFromDate(dateStr) {
  if (!dateStr) return -1
  const m = parseInt(String(dateStr).split('-')[1], 10)
  return Number.isNaN(m) ? -1 : m - 1
}

function getYearFromDate(dateStr) {
  if (!dateStr) return -1
  const y = parseInt(String(dateStr).split('-')[0], 10)
  return Number.isNaN(y) ? -1 : y
}

function resolveCutoffDate(year, monthIndex, tipeLaporan = 'akhir', tanggalLaporan = null) {
  if (tanggalLaporan && /^\d{4}-\d{2}-\d{2}$/.test(String(tanggalLaporan).trim())) {
    const parsed = new Date(`${String(tanggalLaporan).trim()}T00:00:00`)
    if (!Number.isNaN(parsed.getTime())) {
      return {
        dateObj: parsed,
        cutoffDateStr: toYYYYMMDD(parsed),
        lastDay: parsed.getDate(),
        tipe: tipeLaporan
      }
    }
  }
  const dateObj = tipeLaporan === 'pertengahan'
    ? new Date(year, monthIndex, 15)
    : new Date(year, monthIndex + 1, 0)
  return {
    dateObj,
    cutoffDateStr: toYYYYMMDD(dateObj),
    lastDay: dateObj.getDate(),
    tipe: tipeLaporan
  }
}

function isWithinCurrentMonthCutoff(txDateStr, monthIndex, cutoffDateStr) {
  if (!txDateStr) return false
  const clean = String(txDateStr).slice(0, 10)
  return getMonthIndexFromDate(clean) === monthIndex && clean <= cutoffDateStr
}

function getBkuCombinedRows(scoped) {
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
      const sortRek = fullCode
      if (p.jenis === 'Pajak' || p.jenis === 'Pajak LS') fullCode = 'Pajak'
      return {
        id: p.id,
        tanggal: p.tanggal,
        jenis: p.jenis,
        uraian: p.keterangan || '',
        no_bukti: p.nomor_ls || p.no_sp2d || '',
        debet: Number(p.jumlah || 0),
        kredit: 0,
        kode_rekening: fullCode,
        sort_rekening: sortRek,
        urutan: p.urutan || 0,
        type: 'in'
      }
    }),
    ...pengeluaran.map(p => {
      const sk = skMap.get(p.sub_kegiatan_id)
      const rek = rekMap.get(p.kode_rekening_id)
      let fullCode = sk && rek ? `${sk.kode}.${rek.kode}` : ''
      const sortRek = fullCode
      const rincianText = (p.pengeluaran_rincian || []).length > 0
        ? p.pengeluaran_rincian.map(r => `${r.uraian}${r.volume ? ` (${r.volume})` : ''}`).join(', ')
        : (p.keterangan || 'Belanja')
      const isTax = p.jenis === 'Pajak' || p.jenis === 'Pajak LS' ||
        rincianText.startsWith('Setoran PP') ||
        rincianText.toLowerCase().includes('dibayar pp') ||
        rincianText.toLowerCase().startsWith('disetor pp')
      if (isTax) fullCode = 'Pajak'
      return {
        id: p.id,
        tanggal: p.tanggal,
        jenis: isTax ? 'Setoran Pajak' : 'Pengeluaran',
        raw_jenis: p.jenis,
        uraian: rincianText.trim(),
        no_bukti: p.no_bukti || p.nomor_ls || '',
        debet: 0,
        kredit: Number(p.jumlah || 0),
        kode_rekening: fullCode,
        sort_rekening: sortRek,
        urutan: p.urutan || 0,
        type: 'out'
      }
    })
  ]

  return combined.sort((a, b) => {
    const diff = new Date(a.tanggal) - new Date(b.tanggal)
    if (diff !== 0) return diff
    if (a.urutan !== b.urutan) return (a.urutan || 0) - (b.urutan || 0)
    return (a.sort_rekening || '').localeCompare(b.sort_rekening || '')
  })
}

function drawKpaBppSignatures(doc, settings, signY, dateLine, leftX = 14, rightX = 140, variant2 = false) {
  const pageHeight = doc.internal.pageSize.getHeight()
  let y = signY
  if (y + 48 > pageHeight - 10) {
    doc.addPage()
    y = 22
  }
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  if (variant2) {
    doc.text(dateLine, rightX, y)
    doc.text(settings.bpp_jabatan || 'Bendahara Pengeluaran Pembantu,', leftX, y + 10)
    doc.text('Pemeriksa,', rightX, y + 5)
    doc.text(`${settings.kpa_jabatan || 'Kuasa Pengguna Anggaran'},`, rightX, y + 10)
    doc.setFont('helvetica', 'bold')
    doc.text(settings.bpp_nama || '-', leftX, y + 35)
    doc.text(settings.kpa_nama || '-', rightX, y + 35)
    doc.setFont('helvetica', 'normal')
    doc.text(`NIP. ${settings.bpp_nip || '-'}`, leftX, y + 39)
    doc.text(`NIP. ${settings.kpa_nip || '-'}`, rightX, y + 39)
    return
  }

  doc.text('Mengetahui :', leftX, y)
  const kpaJabLines = doc.splitTextToSize(`${settings.kpa_jabatan || 'Kuasa Pengguna Anggaran'},`, 80)
  doc.text(kpaJabLines, leftX, y + 5)

  doc.text(dateLine, rightX, y)
  const bppJabLines = doc.splitTextToSize(`${settings.bpp_jabatan || 'Bendahara Pengeluaran Pembantu'},`, 70)
  doc.text(bppJabLines, rightX, y + 5)

  const signOffset = Math.max(kpaJabLines.length, bppJabLines.length) * 5 + 20
  doc.setFont('helvetica', 'bold')
  doc.text(settings.kpa_nama || '-', leftX, y + signOffset)
  doc.text(settings.bpp_nama || '-', rightX, y + signOffset)
  doc.setFont('helvetica', 'normal')
  doc.text(`NIP. ${settings.kpa_nip || '-'}`, leftX, y + signOffset + 4)
  doc.text(`NIP. ${settings.bpp_nip || '-'}`, rightX, y + signOffset + 4)
}

function drawKopSuratPemprov(doc, settings, pageWidth = 215) {
  const logoBase64 = loadLogoJabarBase64()
  if (logoBase64) {
    try {
      doc.addImage(logoBase64, 'PNG', 14, 10, 22, 24)
    } catch (_) {}
  }
  const centerX = pageWidth / 2
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('PEMERINTAH DAERAH PROVINSI JAWA BARAT', centerX, 13, { align: 'center' })
  doc.setFontSize(12)
  doc.text('BADAN PENDAPATAN DAERAH', centerX, 18, { align: 'center' })
  doc.setFontSize(10)
  doc.text(String(settings.unit_kerja || '').toUpperCase(), centerX, 23, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.text(settings.alamat_kantor || '', centerX, 27.5, { align: 'center' })
  doc.text(settings.fax_email || '', centerX, 31, { align: 'center' })
  doc.text(settings.kode_pos_line || '', centerX, 34.5, { align: 'center' })

  doc.setLineWidth(0.8)
  doc.line(14, 37, pageWidth - 14, 37)
  doc.setLineWidth(0.25)
  doc.line(14, 38.2, pageWidth - 14, 38.2)
  return 44
}

// ─── Individual Official Report Renderers ─────────────────────────────────────

function renderBkuPage(doc, autoTable, scoped, monthIndex, cutoffInfo, isTriwulan = false) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]
  const { dateObj, cutoffDateStr, lastDay } = cutoffInfo

  const allBku = getBkuCombinedRows(scoped)
  const startMonth = isTriwulan ? Math.floor(monthIndex / 3) * 3 : monthIndex
  const rows = allBku.filter(r => {
    const clean = String(r.tanggal || '').slice(0, 10)
    const m = getMonthIndexFromDate(clean)
    return isTriwulan ? (m >= startMonth && m <= monthIndex && clean <= cutoffDateStr) : (m === monthIndex && clean <= cutoffDateStr)
  })
  const prevRows = allBku.filter(r => {
    const m = getMonthIndexFromDate(r.tanggal)
    return m >= 0 && m < startMonth
  })

  const totalDebetLalu = prevRows.reduce((s, r) => s + r.debet, 0)
  const totalKreditLalu = prevRows.reduce((s, r) => s + r.kredit, 0)
  const totalDebetIni = rows.reduce((s, r) => s + r.debet, 0)
  const totalKreditIni = rows.reduce((s, r) => s + r.kredit, 0)
  const totalDebetSemua = totalDebetIni + totalDebetLalu
  const totalKreditSemua = totalKreditIni + totalKreditLalu
  const saldo = totalDebetSemua - totalKreditSemua

  const centerX = doc.internal.pageSize.getWidth() / 2
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text(isTriwulan ? 'BUKU KAS UMUM (TRIWULAN)' : 'BUKU KAS UMUM', centerX, 15, { align: 'center' })
  const subtitle = cutoffInfo.tipe === 'pertengahan'
    ? `PERTENGAHAN BULAN S.D ${lastDay} ${monthName} ${year}`
    : `BULAN ${monthName} ${year}`
  doc.text(subtitle, centerX, 21, { align: 'center' })

  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  const startY = 30
  doc.text('Unit Kerja', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 65, startY)
  doc.text('Kuasa Pengguna Anggaran', 14, startY + 5); doc.text(`: ${settings.kpa_nama || ''}`, 65, startY + 5)
  doc.text('Bendahara Pengeluaran Pembantu', 14, startY + 10); doc.text(`: ${settings.bpp_nama || ''}`, 65, startY + 10)

  const head = [
    ['No.', 'Tanggal', 'Kode Rekening', 'Uraian', 'Penerimaan', 'Pengeluaran'],
    ['1', '2', '3', '4', '5', '6']
  ]
  const body = rows.length > 0
    ? rows.map((r, i) => [
        i + 1,
        formatTanggal(r.tanggal),
        r.kode_rekening || '',
        r.uraian || '',
        r.debet > 0 ? stripRp(r.debet) : '',
        r.kredit > 0 ? stripRp(r.kredit) : ''
      ])
    : [['-', '-', '-', 'Tidak ada transaksi pada periode ini', '-', '-']]

  const foot = [
    [
      { content: isTriwulan ? 'Jumlah bulan ini' : 'Jumlah bulan ini', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalDebetIni), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalKreditIni), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'Jumlah s/d bulan lalu', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalDebetLalu), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalKreditLalu), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: `Jumlah Semua s/d Tanggal ${lastDay} ${monthName} ${year}`, colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalDebetSemua), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(totalKreditSemua), styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'Saldo Buku', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: '', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(saldo), styles: { halign: 'right', fontStyle: 'bold' } }
    ]
  ]

  autoTable(doc, {
    startY: startY + 18,
    head,
    body,
    foot,
    showFoot: 'lastPage',
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center', valign: 'middle' },
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 35, fontStyle: 'bold' },
      3: { cellWidth: 'auto', overflow: 'linebreak' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 25, halign: 'right' }
    }
  })

  let finalY = doc.lastAutoTable.finalY + 8
  const pageHeight = doc.internal.pageSize.getHeight()
  const dayName = dateObj.toLocaleDateString('id-ID', { weekday: 'long' })

  if (isTriwulan) {
    if (finalY + 60 > pageHeight - 10) { doc.addPage(); finalY = 20 }
    doc.setFontSize(8)
    const monthTitle = BULAN_TITLE[monthIndex]
    const prevM = monthIndex === 0 ? 11 : monthIndex - 1
    const prevY = monthIndex === 0 ? year - 1 : year
    const prevLastDay = new Date(prevY, prevM + 1, 0).getDate()
    const openText = `Pada hari ini, ${dayName} tanggal ${lastDay} ${monthTitle} ${year} Jam 13.00 WIB. Buku Kas Umum Kami Buka Kembali (Selaku Kuasa Pengguna Anggaran) dengan menunjukkan keadaan kas sebagai berikut :`
    const wrappedOpen = doc.splitTextToSize(openText, 180)
    doc.text(wrappedOpen, 14, finalY)
    finalY += 3 + (wrappedOpen.length * 3.5)

    autoTable(doc, {
      startY: finalY,
      body: [
        [`Penerimaan dan pengeluaran dari tanggal 01 ${monthTitle} ${year} s/d ${lastDay} ${monthTitle} ${year}`, stripRp(totalDebetIni), stripRp(totalKreditIni)],
        [`Penerimaan dan pengeluaran dari tanggal 02 Januari ${year} s/d ${prevLastDay} ${BULAN_TITLE[prevM]} ${prevY}`, stripRp(totalDebetLalu), stripRp(totalKreditLalu)],
        [`Penerimaan dan pengeluaran s/d ${lastDay} ${monthTitle} ${year}`, stripRp(totalDebetSemua), stripRp(totalKreditSemua)],
        [`Saldo Buku sampai dengan tanggal ${lastDay} ${monthTitle} ${year}`, '', stripRp(saldo)],
        [{ content: `Saldo Kas sampai dengan tanggal ${lastDay} ${monthTitle} ${year}`, styles: { fontStyle: 'bold' } }, '', { content: stripRp(saldo), styles: { fontStyle: 'bold' } }],
        [{ content: 'Perbedaan Positif / Negatif : Rp. nihil ,-', colSpan: 3, styles: { halign: 'left' } }]
      ],
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
      columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 30, halign: 'right' }, 2: { cellWidth: 30, halign: 'right' } }
    })
    finalY = doc.lastAutoTable.finalY + 8
  }

  if (finalY + 85 > pageHeight - 10) {
    doc.addPage()
    finalY = 20
  }

  doc.setFontSize(8)
  const closingText = `Pada hari ${dayName} tanggal ${terbilang(lastDay)} bulan ${monthName} tahun ${terbilang(year)}, oleh kami Buku Kas Umum ditutup.`
  const wrappedClosing = doc.splitTextToSize(closingText, 180)
  doc.setFont('helvetica', 'normal')
  doc.text(wrappedClosing, 14, finalY)

  let rincianY = finalY + 5 + (wrappedClosing.length * 3.5)
  doc.text('a. Saldo Tunai', 14, rincianY); doc.text(': Rp', 45, rincianY); doc.text(stripRp(0), 75, rincianY, { align: 'right' }); rincianY += 5
  doc.text('b. Saldo Bank', 14, rincianY); doc.text(': Rp', 45, rincianY); doc.text(stripRp(saldo), 75, rincianY, { align: 'right' })
  doc.setLineWidth(0.2); doc.line(45, rincianY + 1.5, 77, rincianY + 1.5); doc.text('+', 79, rincianY + 1.5); rincianY += 5
  doc.text('Jumlah', 14, rincianY); doc.text(': Rp', 45, rincianY); doc.text(stripRp(saldo), 75, rincianY, { align: 'right' }); rincianY += 5
  doc.text('Kelebihan Rp,-.', 14, rincianY)

  drawKpaBppSignatures(doc, settings, rincianY + 12, `${settings.lokasi}, ${lastDay} ${monthName.toLowerCase()} ${year}`, 14, 140)
}

function renderBkuSubKegPage(doc, autoTable, scoped, monthIndex, cutoffInfo) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]
  const { cutoffDateStr, lastDay } = cutoffInfo

  const allBku = getBkuCombinedRows(scoped)
  const rows = allBku.filter(r => isWithinCurrentMonthCutoff(r.tanggal, monthIndex, cutoffDateStr))
  const numberedRows = rows.map((r, i) => ({ ...r, bkuNo: i + 1 }))

  const groups = new Map()
  numberedRows.forEach(r => {
    let skKey = 'Pajak'
    let skLabel = 'Pajak / Penerimaan Umum'
    if (r.kode_rekening && r.kode_rekening !== 'Pajak') {
      const matched = scoped.subKegiatan.find(sk => r.kode_rekening.startsWith(sk.kode + '.'))
      if (matched) {
        skKey = matched.kode
        skLabel = `${matched.kode} — ${matched.nama}`
      } else {
        skKey = r.kode_rekening
        skLabel = r.kode_rekening
      }
    }
    if (!groups.has(skKey)) groups.set(skKey, { label: skLabel, rows: [] })
    groups.get(skKey).rows.push(r)
  })

  if (groups.size === 0) {
    groups.set('KOSONG', { label: 'Tidak ada transaksi', rows: [] })
  }

  const sortedKeys = [...groups.keys()].sort((a, b) => {
    if (a === 'Pajak') return 1
    if (b === 'Pajak') return -1
    return a.localeCompare(b)
  })

  sortedKeys.forEach((skKey, idx) => {
    if (idx > 0) doc.addPage()
    const group = groups.get(skKey)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
    doc.text('BUKU KAS UMUM - PER SUB KEGIATAN', 105, 13, { align: 'center' })
    doc.setFontSize(10)
    const subtitle = cutoffInfo.tipe === 'pertengahan'
      ? `PERTENGAHAN BULAN S.D ${lastDay} ${monthName} ${year}`
      : `BULAN ${monthName} ${year}`
    doc.text(subtitle, 105, 19, { align: 'center' })

    doc.setFontSize(7.5); doc.setFont('helvetica', 'normal')
    const startY = 27
    doc.text('Unit Kerja', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 65, startY)
    doc.text('Kuasa Pengguna Anggaran', 14, startY + 4); doc.text(`: ${settings.kpa_nama || ''}`, 65, startY + 4)
    doc.text('Bendahara Pengeluaran Pembantu', 14, startY + 8); doc.text(`: ${settings.bpp_nama || ''}`, 65, startY + 8)
    doc.setFont('helvetica', 'bold'); doc.text('Sub Kegiatan', 14, startY + 14)
    doc.setFont('helvetica', 'normal')
    const skLines = doc.splitTextToSize(`: ${group.label}`, 120)
    doc.text(skLines, 65, startY + 14)

    const body = group.rows.length > 0
      ? group.rows.map(r => [r.bkuNo, formatTanggal(r.tanggal), r.kode_rekening || '', r.uraian || '', r.debet > 0 ? stripRp(r.debet) : '', r.kredit > 0 ? stripRp(r.kredit) : ''])
      : [['-', '-', '-', 'Tidak ada transaksi', '-', '-']]
    const totD = group.rows.reduce((s, r) => s + r.debet, 0)
    const totK = group.rows.reduce((s, r) => s + r.kredit, 0)

    autoTable(doc, {
      startY: startY + 16 + (skLines.length * 3.5),
      head: [['No. BKU', 'Tanggal', 'Kode Rekening', 'Uraian', 'Penerimaan', 'Pengeluaran'], ['1', '2', '3', '4', '5', '6']],
      body,
      foot: [[
        { content: 'Jumlah', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
        { content: totD > 0 ? stripRp(totD) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
        { content: totK > 0 ? stripRp(totK) : '-', styles: { halign: 'right', fontStyle: 'bold' } }
      ]],
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
      headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 20, halign: 'center' }, 2: { cellWidth: 32, fontStyle: 'bold' }, 3: { cellWidth: 'auto' }, 4: { cellWidth: 25, halign: 'right' }, 5: { cellWidth: 25, halign: 'right' } }
    })
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 15, `${settings.lokasi}, ${lastDay} ${monthName.toLowerCase()} ${year}`, 14, 140)
}

function renderRealisasiPage(doc, autoTable, scoped, cutoffInfo = null) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const cutoffStr = cutoffInfo?.cutoffDateStr || `${year}-12-31`
  const pengNonPajak = scoped.pengeluaran.filter(p =>
    p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS' && String(p.tanggal || '').slice(0, 10) <= cutoffStr
  )

  const realPerRek = {}
  for (const p of pengNonPajak) {
    if (!p.kode_rekening_id) continue
    realPerRek[p.kode_rekening_id] = (realPerRek[p.kode_rekening_id] || 0) + Number(p.jumlah || 0)
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('LAPORAN REALISASI ANGGARAN', 105, 15, { align: 'center' })
  const periodTitle = cutoffInfo?.tipe === 'pertengahan'
    ? `TAHUN ANGGARAN ${year} (S.D ${formatTanggal(cutoffStr)})`
    : `TAHUN ANGGARAN ${year}`
  doc.text(periodTitle, 105, 21, { align: 'center' })
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text(`Unit Kerja : ${settings.unit_kerja}`, 14, 30)

  const head = [['Kode', 'Uraian / Nama Kegiatan', 'Pagu (Rp)', 'Realisasi (Rp)', 'Sisa (Rp)', '%']]
  const body = []
  const pct = (v, t) => (t > 0 ? ((v / t) * 100).toFixed(2) : '0.00')

  let gPagu = 0
  let gReal = 0
  for (const sk of scoped.subKegiatan) {
    const skReal = (sk.kode_rekening || []).reduce((s, r) => s + (realPerRek[r.id] || 0), 0)
    const skPagu = (sk.kode_rekening || []).reduce((s, r) => s + Number(r.pagu_anggaran || 0), 0)
    gPagu += skPagu
    gReal += skReal
    body.push([
      { content: sk.kode, styles: { fontStyle: 'bold' } },
      { content: sk.nama, styles: { fontStyle: 'bold' } },
      { content: stripRp(skPagu), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(skReal), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(skPagu - skReal), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: `${pct(skReal, skPagu)}%`, styles: { fontStyle: 'bold', halign: 'center' } }
    ])
    for (const rek of (sk.kode_rekening || [])) {
      const real = realPerRek[rek.id] || 0
      const pagu = Number(rek.pagu_anggaran || 0)
      body.push([
        `  ${rek.kode}`,
        `  ${rek.uraian}`,
        { content: stripRp(pagu), styles: { halign: 'right' } },
        { content: stripRp(real), styles: { halign: 'right' } },
        { content: stripRp(pagu - real), styles: { halign: 'right' } },
        { content: `${pct(real, pagu)}%`, styles: { halign: 'center' } }
      ])
    }
  }
  body.push([
    { content: 'JUMLAH TOTAL', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 245] } },
    { content: stripRp(gPagu), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 245] } },
    { content: stripRp(gReal), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 245] } },
    { content: stripRp(gPagu - gReal), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 245] } },
    { content: `${pct(gReal, gPagu)}%`, styles: { fontStyle: 'bold', halign: 'center', fillColor: [240, 240, 245] } }
  ])

  autoTable(doc, {
    startY: 38,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], halign: 'center' },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 25 },
      3: { cellWidth: 25 },
      4: { cellWidth: 25 },
      5: { cellWidth: 14 }
    }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi}, ${formatTanggal(cutoffStr)}`, 14, 135)
}

function renderRealisasiTriwulanPage(doc, autoTable, scoped) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const pengNonPajak = scoped.pengeluaran.filter(p => p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS')

  const getQuarterSum = (rekId, qIdx) => {
    const startM = qIdx * 3
    const endM = startM + 2
    return pengNonPajak
      .filter(p => {
        const m = getMonthIndexFromDate(p.tanggal)
        return p.kode_rekening_id === rekId && m >= startM && m <= endM
      })
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('LAPORAN REALISASI ANGGARAN PER TRIWULAN', 148, 15, { align: 'center' })
  doc.text(`TAHUN ANGGARAN ${year}`, 148, 21, { align: 'center' })
  doc.setFontSize(8)
  doc.setFont('helvetica', 'normal')
  doc.text(`Unit Kerja : ${settings.unit_kerja}`, 14, 28)

  const head = [[
    'Kode', 'Uraian / Nama Kegiatan', 'Pagu (Rp)',
    'Triwulan I (Rp)', 'Triwulan II (Rp)', 'Triwulan III (Rp)', 'Triwulan IV (Rp)',
    'Total Realisasi (Rp)', 'Sisa (Rp)'
  ]]
  const body = []
  const grand = { pagu: 0, t1: 0, t2: 0, t3: 0, t4: 0, totalReal: 0, sisa: 0 }

  for (const sk of scoped.subKegiatan) {
    let skP = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0
    const subRows = []
    for (const rek of (sk.kode_rekening || [])) {
      const pagu = Number(rek.pagu_anggaran || 0)
      const t1 = getQuarterSum(rek.id, 0)
      const t2 = getQuarterSum(rek.id, 1)
      const t3 = getQuarterSum(rek.id, 2)
      const t4 = getQuarterSum(rek.id, 3)
      const tot = t1 + t2 + t3 + t4
      const sisa = pagu - tot
      skP += pagu; s1 += t1; s2 += t2; s3 += t3; s4 += t4
      subRows.push([
        `  ${rek.kode}`,
        `  ${rek.uraian}`,
        { content: stripRp(pagu), styles: { halign: 'right' } },
        { content: stripRp(t1), styles: { halign: 'right' } },
        { content: stripRp(t2), styles: { halign: 'right' } },
        { content: stripRp(t3), styles: { halign: 'right' } },
        { content: stripRp(t4), styles: { halign: 'right' } },
        { content: stripRp(tot), styles: { halign: 'right' } },
        { content: stripRp(sisa), styles: { halign: 'right' } }
      ])
    }
    const skTot = s1 + s2 + s3 + s4
    const skSisa = skP - skTot
    grand.pagu += skP; grand.t1 += s1; grand.t2 += s2; grand.t3 += s3; grand.t4 += s4; grand.totalReal += skTot; grand.sisa += skSisa
    body.push([
      { content: sk.kode, styles: { fontStyle: 'bold' } },
      { content: sk.nama, styles: { fontStyle: 'bold' } },
      { content: stripRp(skP), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(s1), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(s2), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(s3), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(s4), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(skTot), styles: { fontStyle: 'bold', halign: 'right' } },
      { content: stripRp(skSisa), styles: { fontStyle: 'bold', halign: 'right' } }
    ])
    body.push(...subRows)
  }

  body.push([
    { content: 'TOTAL', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.pagu), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.t1), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.t2), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.t3), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.t4), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.totalReal), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } },
    { content: stripRp(grand.sisa), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 250] } }
  ])

  autoTable(doc, {
    startY: 33,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], halign: 'center' }
  })
}

function renderLPJAdministratifPage(doc, autoTable, scoped, monthIndex, cutoffInfo) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]
  const { cutoffDateStr, lastDay } = cutoffInfo

  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('PROVINSI JAWA BARAT', 165, 10, { align: 'center' })
  doc.setFontSize(11); doc.text('LAPORAN PERTANGGUNGJAWABAN BENDAHARA PENGELUARAN PEMBANTU', 165, 15, { align: 'center' })
  doc.setFontSize(10)
  doc.text(cutoffInfo.tipe === 'pertengahan' ? `(Administratif - Pertengahan s.d ${formatTanggal(cutoffDateStr)})` : '(Administratif)', 165, 20, { align: 'center' })
  doc.setFontSize(8); doc.setFont('helvetica', 'normal')
  const startY = 30
  doc.text('SKPD', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 75, startY)
  doc.text('KUASA PENGGUNA ANGGARAN', 14, startY + 5); doc.text(`: ${settings.kpa_nama || ''}`, 75, startY + 5)
  doc.text('BENDAHARA PENGELUARAN PEMBANTU', 14, startY + 10); doc.text(`: ${settings.bpp_nama || ''}`, 75, startY + 10)
  doc.text('TAHUN ANGGARAN', 14, startY + 15); doc.text(`: ${year}`, 75, startY + 15)
  doc.text('BULAN', 14, startY + 20); doc.text(`: ${monthName} ${year}`, 75, startY + 20)

  const sumBy = (items, jenisList, isIni) => items
    .filter(p => {
      const clean = String(p.tanggal || '').slice(0, 10)
      const m = getMonthIndexFromDate(clean)
      const y = getYearFromDate(clean)
      if (!jenisList.includes(p.jenis)) return false
      return isIni
        ? (y === year && m === monthIndex && clean <= cutoffDateStr)
        : (y === year && m >= 0 && m < monthIndex)
    })
    .reduce((s, p) => s + Number(p.jumlah || 0), 0)

  const body = []
  const gt = { pagu: 0, lsL: 0, lsI: 0, lsS: 0, guL: 0, guI: 0, guS: 0, tot: 0 }

  for (const sk of scoped.subKegiatan) {
    const skt = { pagu: 0, lsL: 0, lsI: 0, lsS: 0, guL: 0, guI: 0, guS: 0, tot: 0 }
    const subRows = []
    for (const rek of (sk.kode_rekening || [])) {
      const rp = scoped.pengeluaran.filter(p => p.kode_rekening_id === rek.id)
      const lsL = sumBy(rp, ['LS'], false)
      const lsI = sumBy(rp, ['LS'], true)
      const lsS = lsL + lsI
      const guL = sumBy(rp, ['GU', 'UP', 'TU', 'KKPD'], false)
      const guI = sumBy(rp, ['GU', 'UP', 'TU', 'KKPD'], true)
      const guS = guL + guI
      const tot = lsS + guS
      const pagu = Number(rek.pagu_anggaran || 0)
      const cp = (rek.kode || '').split('.'); while (cp.length < 6) cp.push('')

      const f = v => (v > 0 ? stripRp(v) : '-')
      subRows.push([
        ...cp.slice(0, 6).map(p => ({ content: p, styles: { halign: 'center' } })),
        { content: rek.uraian, styles: { overflow: 'linebreak' } },
        stripRp(pagu), '-', '-', '-',
        f(lsL), f(lsI), f(lsS),
        f(guL), f(guI), f(guS),
        f(tot), stripRp(pagu - tot)
      ])
      skt.pagu += pagu; skt.lsL += lsL; skt.lsI += lsI; skt.lsS += lsS
      skt.guL += guL; skt.guI += guI; skt.guS += guS; skt.tot += tot
    }
    const f = v => (v > 0 ? stripRp(v) : '-')
    body.push([
      { content: sk.kode, colSpan: 6, styles: { fontStyle: 'bold', halign: 'center', fillColor: [240, 240, 240] } },
      { content: sk.nama, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } },
      { content: f(skt.pagu), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: '-', styles: { fillColor: [240, 240, 240], halign: 'center' } },
      { content: '-', styles: { fillColor: [240, 240, 240], halign: 'center' } },
      { content: '-', styles: { fillColor: [240, 240, 240], halign: 'center' } },
      { content: f(skt.lsL), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.lsI), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.lsS), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.guL), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.guI), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.guS), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: f(skt.tot), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } },
      { content: stripRp(skt.pagu - skt.tot), styles: { fontStyle: 'bold', halign: 'right', fillColor: [240, 240, 240] } }
    ])
    body.push(...subRows)
    gt.pagu += skt.pagu; gt.lsL += skt.lsL; gt.lsI += skt.lsI; gt.lsS += skt.lsS
    gt.guL += skt.guL; gt.guI += skt.guI; gt.guS += skt.guS; gt.tot += skt.tot
  }

  const f = v => (v > 0 ? stripRp(v) : '-')
  body.push([
    { content: 'JUMLAH', colSpan: 7, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: stripRp(gt.pagu), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: '-', styles: { halign: 'center' } },
    { content: '-', styles: { halign: 'center' } },
    { content: '-', styles: { halign: 'center' } },
    { content: f(gt.lsL), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.lsI), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.lsS), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.guL), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.guI), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.guS), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: f(gt.tot), styles: { fontStyle: 'bold', halign: 'right' } },
    { content: stripRp(gt.pagu - gt.tot), styles: { fontStyle: 'bold', halign: 'right' } }
  ])

  const head = [
    [
      { content: 'Kode Rekening', colSpan: 6, rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Uraian', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Jumlah Anggaran', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'LS Gaji', colSpan: 3, styles: { halign: 'center' } },
      { content: 'LS Barang & Jasa', colSpan: 3, styles: { halign: 'center' } },
      { content: 'UP / GU / TU', colSpan: 3, styles: { halign: 'center' } },
      { content: 'Jumlah s.d Bulan Ini', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'Sisa Pagu', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
    ],
    ['Lalu', 'Ini', 's.d Ini', 'Lalu', 'Ini', 's.d Ini', 'Lalu', 'Ini', 's.d Ini']
  ]

  autoTable(doc, {
    startY: 54,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 6, cellPadding: 1, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], fontStyle: 'bold', textColor: [0, 0, 0] }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 10, `${settings.lokasi}, ${lastDay} ${monthName.toLowerCase()} ${year}`, 20, 220)
}

function renderLPJPeriodePage(doc, autoTable, scoped, monthIndex, cutoffInfo, midDateInput = null) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]

  const startStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`
  const midStr = (midDateInput && /^\d{4}-\d{2}-\d{2}$/.test(midDateInput))
    ? midDateInput
    : (cutoffInfo.tipe === 'pertengahan' ? cutoffInfo.cutoffDateStr : `${year}-${String(monthIndex + 1).padStart(2, '0')}-15`)
  const endStr = cutoffInfo.tipe === 'pertengahan'
    ? toYYYYMMDD(new Date(year, monthIndex + 1, 0))
    : cutoffInfo.cutoffDateStr
  const sigDateObj = new Date(`${endStr}T00:00:00`)

  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('PROVINSI JAWA BARAT', 165, 10, { align: 'center' })
  doc.setFontSize(11); doc.text('LAPORAN PER PERIODE BENDAHARA PENGELUARAN PEMBANTU', 165, 15, { align: 'center' })
  doc.setFontSize(8.5); doc.text(`Periode ke 1 (${formatTanggal(startStr)} s.d ${formatTanggal(midStr)}) & Periode ke 2 (${formatTanggal(midStr)} s.d ${formatTanggal(endStr)})`, 165, 20, { align: 'center' })
  doc.setFontSize(8); doc.setFont('helvetica', 'normal')
  const startY = 26
  doc.text('SKPD', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 75, startY)
  doc.text('KUASA PENGGUNA ANGGARAN', 14, startY + 4.5); doc.text(`: ${settings.kpa_nama || ''}`, 75, startY + 4.5)
  doc.text('BENDAHARA PENGELUARAN PEMBANTU', 14, startY + 9); doc.text(`: ${settings.bpp_nama || ''}`, 75, startY + 9)
  doc.text('TAHUN ANGGARAN', 14, startY + 13.5); doc.text(`: ${year}`, 75, startY + 13.5)
  doc.text('BULAN', 14, startY + 18); doc.text(`: ${monthName} ${year}`, 75, startY + 18)

  const sumJ = (items) => items.reduce((s, p) => s + Number(p.jumlah || 0), 0)
  const filterByTime = (items, timeKey) => items.filter(p => {
    const clean = String(p.tanggal || '').slice(0, 10)
    if (!clean) return false
    if (timeKey === 'lalu') return clean < startStr
    if (timeKey === 'p1') return clean >= startStr && clean <= midStr
    if (timeKey === 'p2') return clean > midStr && clean <= endStr
    return false
  })
  const getAmt = (items, jenisList, timeKey) => sumJ(filterByTime(items.filter(p => jenisList.includes(p.jenis)), timeKey))

  const root = { pagu: 0, ls: { lalu: 0, p1: 0, p2: 0, sd: 0 }, gu: { lalu: 0, p1: 0, p2: 0, sd: 0 } }
  const tree = new Map()
  const globalRekMap = {}

  const addChain = (targetMap, kode, uraian, pagu, ls, gu) => {
    const parts = String(kode || '').split('.')
    for (let i = 1; i <= parts.length; i++) {
      const cur = parts.slice(0, i).join('.')
      const isLeaf = i === parts.length
      if (!targetMap[cur]) {
        targetMap[cur] = { kode: cur, uraian: isLeaf ? uraian : (PARENT_REK_DICT[cur] || ''), pagu: 0, ls: { lalu: 0, p1: 0, p2: 0, sd: 0 }, gu: { lalu: 0, p1: 0, p2: 0, sd: 0 } }
      }
      const e = targetMap[cur]
      e.pagu += pagu
      e.ls.lalu += ls.lalu; e.ls.p1 += ls.p1; e.ls.p2 += ls.p2; e.ls.sd += ls.sd
      e.gu.lalu += gu.lalu; e.gu.p1 += gu.p1; e.gu.p2 += gu.p2; e.gu.sd += gu.sd
    }
  }

  for (const sk of scoped.subKegiatan) {
    const prog = sk.kegiatan?.program || { id: 'no-prog', kode: '?', nama: 'Tanpa Program' }
    const keg = sk.kegiatan || { id: 'no-keg', kode: '?', nama: 'Tanpa Kegiatan' }
    if (!tree.has(prog.id)) tree.set(prog.id, { ...prog, pagu: 0, ls: { lalu: 0, p1: 0, p2: 0, sd: 0 }, gu: { lalu: 0, p1: 0, p2: 0, sd: 0 }, kegiatans: new Map() })
    const progObj = tree.get(prog.id)
    if (!progObj.kegiatans.has(keg.id)) progObj.kegiatans.set(keg.id, { ...keg, pagu: 0, ls: { lalu: 0, p1: 0, p2: 0, sd: 0 }, gu: { lalu: 0, p1: 0, p2: 0, sd: 0 }, subKegiatans: new Map() })
    const kegObj = progObj.kegiatans.get(keg.id)
    const skObj = { id: sk.id, kode: sk.kode, nama: sk.nama, pagu: 0, ls: { lalu: 0, p1: 0, p2: 0, sd: 0 }, gu: { lalu: 0, p1: 0, p2: 0, sd: 0 }, rekenings: [] }
    const localRekMap = {}

    for (const rek of (sk.kode_rekening || [])) {
      const rp = scoped.pengeluaran.filter(p => p.kode_rekening_id === rek.id)
      const ls = { lalu: getAmt(rp, ['LS'], 'lalu'), p1: getAmt(rp, ['LS'], 'p1'), p2: getAmt(rp, ['LS'], 'p2'), sd: 0 }
      ls.sd = ls.lalu + ls.p1 + ls.p2
      const gu = { lalu: getAmt(rp, ['GU', 'UP', 'TU', 'KKPD'], 'lalu'), p1: getAmt(rp, ['GU', 'UP', 'TU', 'KKPD'], 'p1'), p2: getAmt(rp, ['GU', 'UP', 'TU', 'KKPD'], 'p2'), sd: 0 }
      gu.sd = gu.lalu + gu.p1 + gu.p2
      const pagu = Number(rek.pagu_anggaran || 0)
      addChain(localRekMap, rek.kode, rek.uraian, pagu, ls, gu)
      addChain(globalRekMap, rek.kode, rek.uraian, pagu, ls, gu)
      skObj.pagu += pagu
      skObj.ls.lalu += ls.lalu; skObj.ls.p1 += ls.p1; skObj.ls.p2 += ls.p2; skObj.ls.sd += ls.sd
      skObj.gu.lalu += gu.lalu; skObj.gu.p1 += gu.p1; skObj.gu.p2 += gu.p2; skObj.gu.sd += gu.sd
    }
    skObj.rekenings = Object.values(localRekMap).sort((a, b) => a.kode.localeCompare(b.kode))
    kegObj.subKegiatans.set(sk.id, skObj)
    kegObj.pagu += skObj.pagu
    kegObj.ls.lalu += skObj.ls.lalu; kegObj.ls.p1 += skObj.ls.p1; kegObj.ls.p2 += skObj.ls.p2; kegObj.ls.sd += skObj.ls.sd
    kegObj.gu.lalu += skObj.gu.lalu; kegObj.gu.p1 += skObj.gu.p1; kegObj.gu.p2 += skObj.gu.p2; kegObj.gu.sd += skObj.gu.sd
  }

  tree.forEach(progObj => {
    progObj.kegiatans.forEach(kegObj => {
      progObj.pagu += kegObj.pagu
      progObj.ls.lalu += kegObj.ls.lalu; progObj.ls.p1 += kegObj.ls.p1; progObj.ls.p2 += kegObj.ls.p2; progObj.ls.sd += kegObj.ls.sd
      progObj.gu.lalu += kegObj.gu.lalu; progObj.gu.p1 += kegObj.gu.p1; progObj.gu.p2 += kegObj.gu.p2; progObj.gu.sd += kegObj.gu.sd
    })
    root.pagu += progObj.pagu
    root.ls.lalu += progObj.ls.lalu; root.ls.p1 += progObj.ls.p1; root.ls.p2 += progObj.ls.p2; root.ls.sd += progObj.ls.sd
    root.gu.lalu += progObj.gu.lalu; root.gu.p1 += progObj.gu.p1; root.gu.p2 += progObj.gu.p2; root.gu.sd += progObj.gu.sd
  })

  const fmt = v => (v > 0 ? stripRp(v) : '-')
  const makeRow = (no, kode, uraian, pagu, ls, gu, isBold = false, fillColor = null) => {
    const tS = ls.sd + gu.sd
    const st = { fontStyle: isBold ? 'bold' : 'normal', ...(fillColor ? { fillColor } : {}) }
    return [
      { content: no, styles: st }, { content: kode, styles: st }, { content: uraian, styles: st },
      { content: fmt(pagu), styles: { ...st, halign: 'right' } },
      { content: fmt(ls.lalu), styles: { ...st, halign: 'right' } }, { content: fmt(ls.p1), styles: { ...st, halign: 'right' } }, { content: fmt(ls.p2), styles: { ...st, halign: 'right' } }, { content: fmt(ls.sd), styles: { ...st, halign: 'right' } },
      { content: fmt(gu.lalu), styles: { ...st, halign: 'right' } }, { content: fmt(gu.p1), styles: { ...st, halign: 'right' } }, { content: fmt(gu.p2), styles: { ...st, halign: 'right' } }, { content: fmt(gu.sd), styles: { ...st, halign: 'right' } },
      { content: fmt(tS), styles: { ...st, halign: 'right', fontStyle: 'bold' } },
      { content: fmt(pagu - tS), styles: { ...st, halign: 'right' } }
    ]
  }

  const body = []
  Object.keys(globalRekMap).filter(k => k === '5' || k === '5.1' || k === '5.2').sort().forEach(k => {
    const e = globalRekMap[k]
    body.push(makeRow('', `${e.kode}.`, e.uraian.toUpperCase(), e.pagu, e.ls, e.gu, true, [240, 240, 240]))
  })
  let progIdx = 1
  tree.forEach(progObj => {
    const progRom = romanize(progIdx++)
    body.push(makeRow(progRom, progObj.kode, String(progObj.nama || '').toUpperCase(), progObj.pagu, progObj.ls, progObj.gu, true, [235, 245, 255]))
    let kegIdx = 1
    progObj.kegiatans.forEach(kegObj => {
      const kegNo = `${progRom}.${kegIdx++}`
      body.push(makeRow(kegNo, kegObj.kode, String(kegObj.nama || '').toUpperCase(), kegObj.pagu, kegObj.ls, kegObj.gu, true, [248, 248, 248]))
      let skIdx = 1
      kegObj.subKegiatans.forEach(skObj => {
        body.push(makeRow(`${kegNo}.${skIdx++}`, skObj.kode, String(skObj.nama || '').toUpperCase(), skObj.pagu, skObj.ls, skObj.gu, true))
        skObj.rekenings.forEach(r => body.push(makeRow('', r.kode, r.uraian, r.pagu, r.ls, r.gu, false)))
      })
    })
  })
  body.push(makeRow('JUMLAH', '', '', root.pagu, root.ls, root.gu, true, [220, 220, 220]))

  const head = [
    [
      { content: 'NO', rowSpan: 2 }, { content: 'Kode Rekening', rowSpan: 2 }, { content: 'Uraian', rowSpan: 2 }, { content: 'Jumlah Anggaran', rowSpan: 2 },
      { content: 'SPJ - LS Barang & Jasa', colSpan: 4 }, { content: 'SPJ - UP/GU/TU', colSpan: 4 },
      { content: 'Jumlah SPJ s/d Bulan ini', rowSpan: 2 }, { content: 'SISA PAGU ANGGARAN', rowSpan: 2 }
    ],
    ['s.d. Bulan lalu', 'Periode ke 1', 'Periode ke 2', 's.d. Bulan ini', 's.d. Bulan lalu', 'Periode ke 1', 'Periode ke 2', 's.d. Bulan ini'],
    ['1', '2', '3', '4', '5', '6', '7', '8=5+6+7', '9', '10', '11', '12=9+10+11', '13=8+12', '14=4-13']
  ]

  autoTable(doc, {
    startY: 50,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 5.5, cellPadding: 0.8, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center', valign: 'middle' }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 10, `${settings.lokasi}, ${sigDateObj.getDate()} ${BULAN_TITLE[sigDateObj.getMonth()]} ${sigDateObj.getFullYear()}`, 14, 245)
}

function renderBukuPembantuPajakPage(doc, autoTable, scoped, monthIndex, cutoffInfo) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]
  const { cutoffDateStr, lastDay } = cutoffInfo

  const allBku = getBkuCombinedRows(scoped).filter(r => r.kode_rekening === 'Pajak')
  const rows = allBku.filter(r => isWithinCurrentMonthCutoff(r.tanggal, monthIndex, cutoffDateStr))
  const prevRows = allBku.filter(r => {
    const m = getMonthIndexFromDate(r.tanggal)
    return m >= 0 && m < monthIndex
  })

  const debetLalu = prevRows.reduce((s, r) => s + r.debet, 0)
  const kreditLalu = prevRows.reduce((s, r) => s + r.kredit, 0)
  const debetIni = rows.reduce((s, r) => s + r.debet, 0)
  const kreditIni = rows.reduce((s, r) => s + r.kredit, 0)
  const debetSemua = debetIni + debetLalu
  const kreditSemua = kreditIni + kreditLalu
  const saldoAkhir = debetSemua - kreditSemua

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text('PEMERINTAH PROVINSI JAWA BARAT', 105, 12, { align: 'center' })
  doc.text('BADAN PENDAPATAN DAERAH', 105, 17, { align: 'center' })
  doc.setFontSize(11)
  doc.text('BUKU PEMBANTU PAJAK', 105, 23, { align: 'center' })

  doc.setFontSize(8); doc.setFont('helvetica', 'normal')
  const startY = 32
  doc.text('SKPD', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 65, startY)
  doc.text('Kuasa Pengguna Anggaran', 14, startY + 5); doc.text(`: ${settings.kpa_nama || ''}`, 65, startY + 5)
  doc.text('Bendahara Pengeluaran Pembantu', 14, startY + 10); doc.text(`: ${settings.bpp_nama || ''}`, 65, startY + 10)
  doc.text('Bulan', 14, startY + 15)
  doc.text(`: ${cutoffInfo.tipe === 'pertengahan' ? `PERTENGAHAN S.D ${lastDay} ${monthName} ${year}` : `${monthName} ${year}`}`, 65, startY + 15)

  let runningSaldo = debetLalu - kreditLalu
  const body = rows.length > 0
    ? rows.map((r, i) => {
        runningSaldo += (r.debet - r.kredit)
        return [
          i + 1,
          formatTanggal(r.tanggal),
          r.uraian || '',
          r.debet > 0 ? stripRp(r.debet) : '-',
          r.kredit > 0 ? stripRp(r.kredit) : '-',
          runningSaldo > 0 ? stripRp(runningSaldo) : '-'
        ]
      })
    : [['-', '-', 'Tidak ada transaksi pajak pada periode ini', '-', '-', '-']]

  const foot = [
    [
      { content: 'Jumlah bulan ini', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: debetIni > 0 ? stripRp(debetIni) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: kreditIni > 0 ? stripRp(kreditIni) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: '-', styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: 'Jumlah s/d bulan lalu', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: debetLalu > 0 ? stripRp(debetLalu) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: kreditLalu > 0 ? stripRp(kreditLalu) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: '-', styles: { halign: 'right', fontStyle: 'bold' } }
    ],
    [
      { content: `Jumlah semua s/d Tanggal ${lastDay} ${monthName} ${year}`, colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: debetSemua > 0 ? stripRp(debetSemua) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: kreditSemua > 0 ? stripRp(kreditSemua) : '-', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: saldoAkhir > 0 ? stripRp(saldoAkhir) : '-', styles: { halign: 'right', fontStyle: 'bold' } }
    ]
  ]

  autoTable(doc, {
    startY: startY + 22,
    head: [['No.', 'Tanggal', 'Uraian', 'Penerimaan', 'Pengeluaran', 'Saldo'], ['1', '2', '3', '4', '5', '6']],
    body,
    foot,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], halign: 'center', fontStyle: 'bold' },
    footStyles: { fillColor: [250, 250, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { halign: 'center', cellWidth: 22 },
      2: { cellWidth: 'auto' },
      3: { halign: 'right', cellWidth: 28 },
      4: { halign: 'right', cellWidth: 28 },
      5: { halign: 'right', cellWidth: 28 }
    }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi}, ${lastDay} ${monthName.toLowerCase()} ${year}`, 14, 135)
}

function renderBukuSimpananBankPage(doc, autoTable, scoped, monthIndex, cutoffInfo) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const monthName = BULAN_UPPER[monthIndex] || BULAN_UPPER[0]
  const { cutoffDateStr, lastDay } = cutoffInfo

  const bankRowsAll = getBkuCombinedRows(scoped).filter(r => r.jenis !== 'LS' && r.raw_jenis !== 'LS' && r.kode_rekening !== 'Pajak')
  const rows = bankRowsAll.filter(r => isWithinCurrentMonthCutoff(r.tanggal, monthIndex, cutoffDateStr))
  const prevRows = bankRowsAll.filter(r => {
    const m = getMonthIndexFromDate(r.tanggal)
    return m >= 0 && m < monthIndex
  })

  const debetLalu = prevRows.reduce((s, r) => s + r.debet, 0)
  const kreditLalu = prevRows.reduce((s, r) => s + r.kredit, 0)
  const debetIni = rows.reduce((s, r) => s + r.debet, 0)
  const kreditIni = rows.reduce((s, r) => s + r.kredit, 0)
  const debetSemua = debetIni + debetLalu
  const kreditSemua = kreditIni + kreditLalu
  const saldoAkhir = debetSemua - kreditSemua

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text('PEMERINTAH PROVINSI JAWA BARAT', 107.5, 13, { align: 'center' })
  doc.text('BADAN PENDAPATAN DAERAH', 107.5, 18, { align: 'center' })
  doc.setFontSize(10.5)
  doc.text(String(settings.unit_kerja || '').toUpperCase(), 107.5, 23, { align: 'center' })
  doc.setFontSize(11)
  doc.text('BUKU SIMPANAN / BANK', 107.5, 30, { align: 'center' })

  doc.setFontSize(8); doc.setFont('helvetica', 'normal')
  const startY = 38
  doc.text('S K P D', 14, startY); doc.text(`: ${settings.lokasi_wilayah || ''}`, 65, startY)
  doc.text('Kuasa Pengguna Anggaran', 14, startY + 5); doc.text(`: ${settings.kpa_nama || ''}`, 65, startY + 5)
  doc.text('Bendahara Pengeluaran Pembantu', 14, startY + 10); doc.text(`: ${settings.bpp_nama || ''}`, 65, startY + 10)
  doc.text('Bulan', 14, startY + 15)
  doc.text(`: ${cutoffInfo.tipe === 'pertengahan' ? `PERTENGAHAN S.D ${lastDay} ${monthName} ${year}` : `${monthName} ${year}`}`, 65, startY + 15)

  let running = debetLalu - kreditLalu
  const body = rows.length > 0
    ? rows.map((r, i) => {
        running += (r.debet - r.kredit)
        return [
          i + 1,
          formatTanggal(r.tanggal),
          r.uraian || '',
          r.debet > 0 ? stripRp(r.debet) : '',
          r.kredit > 0 ? stripRp(r.kredit) : '',
          stripRp(running)
        ]
      })
    : [['-', '-', 'Tidak ada mutasi simpanan bank pada periode ini', '-', '-', stripRp(running)]]

  const foot = [
    [
      { content: 'Jumlah Bulan Ini', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(debetIni), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(kreditIni), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: '', styles: { fontStyle: 'bold' } }
    ],
    [
      { content: 'Jumlah s.d Bulan Lalu', colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(debetLalu), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(kreditLalu), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: '', styles: { fontStyle: 'bold' } }
    ],
    [
      { content: `Jumlah s.d Tanggal ${lastDay} ${monthName} ${year}`, colSpan: 3, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(debetSemua), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(kreditSemua), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: stripRp(saldoAkhir), styles: { halign: 'right', fontStyle: 'bold' } }
    ]
  ]

  autoTable(doc, {
    startY: startY + 21,
    head: [['NO', 'TANGGAL', 'URAIAN', 'DEBET', 'KREDIT', 'SALDO']],
    body,
    foot,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], halign: 'center', fontStyle: 'bold' },
    footStyles: { fillColor: [250, 250, 250], textColor: [0, 0, 0], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 22, halign: 'center' },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 26, halign: 'right' },
      4: { cellWidth: 26, halign: 'right' },
      5: { cellWidth: 26, halign: 'right' }
    }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi}, ${lastDay} ${monthName.toLowerCase()} ${year}`, 14, 138)
}

function renderBukuPembantuRekeningPage(doc, autoTable, scoped, cutoffInfo = null) {
  const settings = mergeSettings(scoped.settings)
  const cutoffStr = cutoffInfo?.cutoffDateStr || `${scoped.tahunAnggaran}-12-31`
  const pengNonPajak = scoped.pengeluaran.filter(p =>
    p.jenis !== 'Pajak' && p.jenis !== 'Pajak LS' && String(p.tanggal || '').slice(0, 10) <= cutoffStr
  )
  const groups = []
  for (const sk of scoped.subKegiatan) {
    for (const rek of (sk.kode_rekening || [])) {
      const rows = pengNonPajak.filter(p => p.kode_rekening_id === rek.id)
      if (rows.length > 0 || groups.length === 0) {
        groups.push({ rekening: rek, subKegiatan: sk, rows })
      }
    }
  }

  groups.forEach((group, idx) => {
    if (idx > 0) doc.addPage()
    const rek = group.rekening
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13)
    doc.text('BUKU PEMBANTU KAS', 105, 15, { align: 'center' })
    doc.text('PER RINCIAN OBJEK BELANJA', 105, 21, { align: 'center' })
    doc.setFontSize(8); doc.setFont('helvetica', 'normal')
    const startY = 30
    doc.text('Unit Kerja', 14, startY); doc.text(`: ${settings.unit_kerja || ''}`, 65, startY)
    doc.text('Kode Rekening', 14, startY + 5); doc.text(`: ${rek.kode || ''}`, 65, startY + 5)
    doc.text('Uraian Rekening', 14, startY + 10); doc.text(`: ${rek.uraian || ''}`, 65, startY + 10)

    let currentSaldo = Number(rek.pagu_anggaran || 0)
    const body = group.rows.length > 0
      ? group.rows.map((r, i) => {
          currentSaldo -= Number(r.jumlah || 0)
          const uraian = (r.pengeluaran_rincian || []).length > 0
            ? r.pengeluaran_rincian.map(x => x.uraian).join(', ')
            : (r.keterangan || 'Belanja')
          return [i + 1, formatTanggal(r.tanggal), uraian, '', stripRp(r.jumlah || 0), stripRp(currentSaldo)]
        })
      : [['-', '-', 'Belum ada transaksi pada rekening ini', '', '-', stripRp(currentSaldo)]]

    autoTable(doc, {
      startY: startY + 18,
      head: [['No.', 'Tanggal', 'Uraian', 'Debet', 'Kredit', 'Saldo'], ['1', '2', '3', '4', '5', '6']],
      body,
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
      headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 20, halign: 'center' },
        3: { cellWidth: 22, halign: 'right' },
        4: { cellWidth: 22, halign: 'right' },
        5: { cellWidth: 25, halign: 'right' }
      }
    })
    drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi || ''}, ${formatTanggal(cutoffStr)}`, 14, 140)
  })
}

function renderRekapBulananPage(doc, autoTable, scoped) {
  const year = scoped.tahunAnggaran
  const monthly = BULAN_TITLE.map((bulan, idx) => {
    const pen = scoped.penerimaan
      .filter(p => getMonthIndexFromDate(p.tanggal) === idx)
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)
    const peng = scoped.pengeluaran
      .filter(p => getMonthIndexFromDate(p.tanggal) === idx)
      .reduce((s, p) => s + Number(p.jumlah || 0), 0)
    return { bulan, penerimaan: pen, pengeluaran: peng }
  })

  doc.setFont('helvetica', 'bold'); doc.setFontSize(13)
  doc.text('REKAPITULASI PENERIMAAN DAN PENGELUARAN', 105, 15, { align: 'center' })
  doc.text(`TAHUN ANGGARAN ${year}`, 105, 21, { align: 'center' })

  autoTable(doc, {
    startY: 35,
    head: [['Bulan', 'Penerimaan (Rp)', 'Pengeluaran (Rp)', 'Saldo (Rp)']],
    body: monthly.map(r => [r.bulan, stripRp(r.penerimaan), stripRp(r.pengeluaran), stripRp(r.penerimaan - r.pengeluaran)]),
    theme: 'striped',
    headStyles: { fillColor: [124, 58, 237], halign: 'center' },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } }
  })
}

function renderRppuaPage(doc, autoTable, scoped, monthIndex, cutoffInfo, variant2 = false) {
  const settings = mergeSettings(scoped.settings)
  const { cutoffDateStr } = cutoffInfo
  const displayDate = formatTanggal(cutoffDateStr)

  doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
  doc.text('DAFTAR : REKAPITULASI PENERIMAAN DAN PENGELUARAN UANG ANGGARAN', 105, 15, { align: 'center' })
  doc.text((settings.unit_kerja || '').toUpperCase(), 105, 20, { align: 'center' })
  doc.setFontSize(9)
  doc.text(`MENURUT BUKU KAS UMUM S.D TANGGAL ${displayDate}`, 105, 26, { align: 'center' })

  let runningSaldo = 0, totalPen = 0, totalPeng = 0
  const tableBody = BULAN_UPPER.map((bulan, idx) => {
    const isAfter = idx > monthIndex
    const filterFn = p => {
      const clean = String(p.tanggal || '').slice(0, 10)
      if (p.jenis === 'Pajak' || p.jenis === 'Pajak LS' || getMonthIndexFromDate(clean) !== idx) return false
      return idx === monthIndex ? clean <= cutoffDateStr : true
    }
    const pen = scoped.penerimaan.filter(filterFn).reduce((s, p) => s + Number(p.jumlah || 0), 0)
    const peng = scoped.pengeluaran.filter(filterFn).reduce((s, p) => s + Number(p.jumlah || 0), 0)
    if (!isAfter) {
      runningSaldo += (pen - peng)
      totalPen += pen
      totalPeng += peng
    }
    return [
      idx + 1,
      bulan,
      (!isAfter && pen > 0) ? stripRp(pen) : '-',
      (!isAfter && peng > 0) ? stripRp(peng) : '-',
      !isAfter ? (runningSaldo >= 0 ? stripRp(runningSaldo) : `(${stripRp(Math.abs(runningSaldo))})`) : '-',
      ''
    ]
  })

  const foot = [[
    { content: 'JUMLAH', colSpan: 2, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: stripRp(totalPen), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(totalPeng), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(runningSaldo), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: '', styles: { fontStyle: 'bold' } }
  ]]

  autoTable(doc, {
    startY: 35,
    head: [['NO', 'BULAN', 'PENERIMAAN', 'PENGELUARAN', 'SALDO', 'KETERANGAN']],
    body: tableBody,
    foot,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', textColor: [0, 0, 0], halign: 'center' },
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0] },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 30 },
      2: { cellWidth: 35, halign: 'right' },
      3: { cellWidth: 35, halign: 'right' },
      4: { cellWidth: 35, halign: 'right' }
    }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi || ''}, ${displayDate}`, 14, 140, variant2)
}

function renderRppupPage(doc, autoTable, scoped, monthIndex, cutoffInfo, variant2 = false) {
  const settings = mergeSettings(scoped.settings)
  const { cutoffDateStr } = cutoffInfo
  const displayDate = formatTanggal(cutoffDateStr)

  doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
  doc.text('REKAPITULASI PENERIMAAN DAN PENYETORAN UANG POTONGAN', 148.5, 15, { align: 'center' })
  doc.text((settings.unit_kerja || '').toUpperCase(), 148.5, 20, { align: 'center' })
  doc.setFontSize(9); doc.text(`S.D TANGGAL ${displayDate}`, 148.5, 25, { align: 'center' })

  const head = [
    [
      { content: 'NO', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'BULAN', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'PENERIMAAN', colSpan: 6, styles: { halign: 'center' } },
      { content: 'PENYETORAN', colSpan: 2, styles: { halign: 'center' } },
      { content: 'SISA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
    ],
    ['PPH PASAL 21', 'PPH PASAL 22', 'PPH PASAL 23', 'PPN', 'PPh PASAL 4 AYAT 2', 'JUMLAH', 'TANGGAL', 'JUMLAH']
  ]

  let runningSaldo = 0, totalPen = 0, totalPaid = 0, s21 = 0, s22 = 0, s23 = 0, sPPN = 0, s4 = 0
  const tableBody = BULAN_UPPER.map((bulan, idx) => {
    const isAfter = idx > monthIndex
    const inPeriod = p => {
      const clean = String(p.tanggal || '').slice(0, 10)
      if (getMonthIndexFromDate(clean) !== idx) return false
      return idx === monthIndex ? clean <= cutoffDateStr : true
    }
    const taxIn = scoped.penerimaan.filter(p => (p.jenis === 'Pajak' || p.jenis === 'Pajak LS') && inPeriod(p))
    const taxOut = scoped.pengeluaran.filter(p =>
      inPeriod(p) && (p.jenis === 'Pajak' || p.jenis === 'Pajak LS' || /^(setoran|disetor)\s+pp(n|h)/i.test(p.keterangan || ''))
    )
    const sumKet = (re) => taxIn.filter(p => re.test(p.keterangan || '')).reduce((s, p) => s + Number(p.jumlah || 0), 0)
    const p21 = sumKet(/pph\s*(pasal|psl)?\s*21/i)
    const p22 = sumKet(/pph\s*(pasal|psl)?\s*22/i)
    const p23 = sumKet(/pph\s*(pasal|psl)?\s*23/i)
    const ppn = sumKet(/ppn/i)
    const p4 = sumKet(/pasal\s*4|psl\s*4|4\(2\)/i)
    const totIn = taxIn.reduce((s, p) => s + Number(p.jumlah || 0), 0)
    const totOut = taxOut.reduce((s, p) => s + Number(p.jumlah || 0), 0)
    if (!isAfter) {
      runningSaldo += (totIn - totOut)
      totalPen += totIn; totalPaid += totOut
      s21 += p21; s22 += p22; s23 += p23; sPPN += ppn; s4 += p4
    }
    const f = v => (!isAfter && v > 0 ? stripRp(v) : '-')
    return [idx + 1, bulan, f(p21), f(p22), f(p23), f(ppn), f(p4), f(totIn), '-', f(totOut), !isAfter && runningSaldo > 0 ? stripRp(runningSaldo) : '-']
  })

  const foot = [[
    { content: 'JUMLAH', colSpan: 2, styles: { halign: 'center', fontStyle: 'bold' } },
    { content: stripRp(s21), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(s22), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(s23), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(sPPN), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(s4), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(totalPen), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: '-', styles: { halign: 'center', fontStyle: 'bold' } },
    { content: stripRp(totalPaid), styles: { halign: 'right', fontStyle: 'bold' } },
    { content: stripRp(runningSaldo), styles: { halign: 'right', fontStyle: 'bold' } }
  ]]

  autoTable(doc, {
    startY: 35,
    head,
    body: tableBody,
    foot,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [255, 255, 255], fontStyle: 'bold', textColor: [0, 0, 0] },
    columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 25 }, 8: { cellWidth: 20, halign: 'center' } }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 12, `${settings.lokasi || ''}, ${displayDate}`, 20, 220, variant2)
}

function renderRegisterKasPage(doc, scoped, monthIndex, cutoffInfo, variant2 = false) {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const { cutoffDateStr, lastDay } = cutoffInfo
  const fullDate = `${lastDay} ${BULAN_TITLE[monthIndex]} ${year}`

  const allBku = getBkuCombinedRows(scoped)
  const rowsSd = allBku.filter(r => {
    const clean = String(r.tanggal || '').slice(0, 10)
    const m = getMonthIndexFromDate(clean)
    return m >= 0 && m <= monthIndex && clean <= cutoffDateStr
  })
  const totalDebet = rowsSd.reduce((s, r) => s + r.debet, 0)
  const totalKredit = rowsSd.reduce((s, r) => s + r.kredit, 0)
  const saldo = totalDebet - totalKredit

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text('BADAN PENDAPATAN DAERAH PROVINSI JAWA BARAT', 105, 15, { align: 'center' })
  doc.text('REGISTER PENUTUPAN KAS', 105, 20, { align: 'center' })

  doc.setFontSize(8.5); doc.setFont('helvetica', 'normal')
  let curY = 32
  doc.text('Tanggal Penutupan Kas', 20, curY); doc.text(`:  ${fullDate}`, 82, curY); curY += 5
  doc.text('Nama Penutup Kas', 20, curY); doc.text(`:  ${settings.bpp_nama || ''}`, 82, curY); curY += 5
  doc.text('Jumlah Transaksi s/d Tanggal', 20, curY); doc.text(`:  ${fullDate}`, 82, curY); curY += 5
  doc.text(`Jumlah Penerimaan 01 Januari ${year} s.d ${fullDate}`, 20, curY)
  doc.text(`Rp. ${stripRp(totalDebet)}`, 190, curY, { align: 'right' }); curY += 5
  doc.text(`Jumlah Pengeluaran 01 Januari ${year} s.d ${fullDate}`, 20, curY)
  doc.text(`Rp. ${stripRp(totalKredit)}`, 190, curY, { align: 'right' }); curY += 5
  doc.line(145, curY - 3, 190, curY - 3)
  doc.setFont('helvetica', 'bold')
  doc.text('Saldo Buku / Saldo Kas', 20, curY); doc.text(`Rp. ${stripRp(saldo)}`, 190, curY, { align: 'right' }); curY += 8

  doc.setFont('helvetica', 'normal')
  doc.text('1. Uang Kertas', 20, curY); doc.text('Rp. -', 190, curY, { align: 'right' }); curY += 5
  doc.text('2. Uang Logam', 20, curY); doc.text('Rp. -', 190, curY, { align: 'right' }); curY += 5
  doc.text('3. Kertas Berharga / Saldo Bank / SP2D / Cek', 20, curY); doc.text(`Rp. ${stripRp(saldo)}`, 190, curY, { align: 'right' }); curY += 6
  doc.line(145, curY - 3, 190, curY - 3)
  doc.setFont('helvetica', 'bold')
  doc.text('JUMLAH SELURUHNYA', 20, curY); doc.text(`Rp. ${stripRp(saldo)}`, 190, curY, { align: 'right' })

  drawKpaBppSignatures(doc, settings, curY + 18, `${settings.lokasi}, ${fullDate}`, 20, 130, variant2)
}

function renderBeritaAcaraKasPage(doc, autoTable, scoped, monthIndex, cutoffInfo, mode = 'pemeriksaan') {
  const settings = mergeSettings(scoped.settings)
  const year = scoped.tahunAnggaran
  const { dateObj, cutoffDateStr, lastDay } = cutoffInfo
  const dayName = dateObj.toLocaleDateString('id-ID', { weekday: 'long' })
  const monthName = BULAN_TITLE[monthIndex]
  const fullDate = `${lastDay} ${monthName} ${year}`

  const allBku = getBkuCombinedRows(scoped)
  const rowsIni = allBku.filter(r => isWithinCurrentMonthCutoff(r.tanggal, monthIndex, cutoffDateStr))
  const rowsSd = allBku.filter(r => {
    const clean = String(r.tanggal || '').slice(0, 10)
    const m = getMonthIndexFromDate(clean)
    return m >= 0 && m <= monthIndex && clean <= cutoffDateStr
  })
  const totDebet = rowsSd.reduce((s, r) => s + r.debet, 0)
  const totKredit = rowsSd.reduce((s, r) => s + r.kredit, 0)
  const saldoBuku = totDebet - totKredit
  const debetIni = rowsIni.reduce((s, r) => s + r.debet, 0)
  const kreditIni = rowsIni.reduce((s, r) => s + r.kredit, 0)
  const saldoAwal = saldoBuku - debetIni + kreditIni

  let y = drawKopSuratPemprov(doc, settings, 215)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  const title = mode === 'penutupan' ? 'BERITA ACARA PENUTUPAN KAS' : 'BERITA ACARA PEMERIKSAAN KAS'
  doc.text(title, 107.5, y, { align: 'center' })
  doc.setFontSize(10)
  const subLabel = cutoffInfo.tipe === 'pertengahan'
    ? `PERTENGAHAN BULAN ${monthName.toUpperCase()} TAHUN ${year} (S.D ${fullDate.toUpperCase()})`
    : `BULAN ${monthName.toUpperCase()} TAHUN ${year}`
  doc.text(subLabel, 107.5, y + 5, { align: 'center' })
  y += 14

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  const intro = `Pada hari ini ${dayName} tanggal ${terbilang(lastDay)} bulan ${monthName} tahun ${terbilang(year)}, yang bertanda tangan di bawah ini ${settings.kpa_nama || '-'} selaku ${settings.kpa_jabatan || 'Kuasa Pengguna Anggaran'} melakukan pemeriksaan kas terhadap ${settings.bpp_nama || '-'} selaku ${settings.bpp_jabatan || 'Bendahara Pengeluaran Pembantu'} pada ${settings.unit_kerja || ''}.`
  const wrapped = doc.splitTextToSize(intro, 185)
  doc.text(wrapped, 14, y)
  y += wrapped.length * 5 + 6

  autoTable(doc, {
    startY: y,
    head: [['No.', 'Uraian Pemeriksaan Kas', 'Jumlah (Rp)']],
    body: [
      ['1', 'Saldo Awal Bulan Ini', stripRp(saldoAwal)],
      ['2', `Jumlah Penerimaan Bulan Ini (s.d ${fullDate})`, stripRp(debetIni)],
      ['3', `Jumlah Pengeluaran Bulan Ini (s.d ${fullDate})`, stripRp(kreditIni)],
      ['4', `Total Penerimaan s.d ${fullDate}`, stripRp(totDebet)],
      ['5', `Total Pengeluaran s.d ${fullDate}`, stripRp(totKredit)],
      ['6', 'Saldo Kas Buku (Tunai + Bank)', stripRp(saldoBuku)],
      ['7', 'Terdiri dari: a. Uang Tunai', stripRp(0)],
      ['8', '              b. Saldo Rekening Bank', stripRp(saldoBuku)]
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.1, textColor: [0, 0, 0] },
    headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 45, halign: 'right', fontStyle: 'bold' } }
  })

  drawKpaBppSignatures(doc, settings, doc.lastAutoTable.finalY + 14, `${settings.lokasi}, ${fullDate}`, 14, 130)
}

// ─── Main Public Generator ────────────────────────────────────────────────────

function generateOfficialPdfBuffer(scoped, options = {}) {
  const { jsPDF, autoTable } = loadJsPdf()
  const jenis = String(options.jenisLaporan || 'bku').toLowerCase().trim()
  const year = scoped.tahunAnggaran
  const monthIndex = (options.filterBulan && options.filterBulan >= 1 && options.filterBulan <= 12)
    ? options.filterBulan - 1
    : new Date().getMonth()
  const monthLabel = BULAN_UPPER[monthIndex]
  const tipeLaporan = String(options.tipeLaporan || 'akhir').toLowerCase().trim() === 'pertengahan' ? 'pertengahan' : 'akhir'
  const cutoffInfo = resolveCutoffDate(year, monthIndex, tipeLaporan, options.tanggalLaporan)
  const suffixMode = tipeLaporan === 'pertengahan' ? `_PERTENGAHAN_TGL${cutoffInfo.lastDay}` : ''

  let doc
  let reportTitle = 'Laporan Keuangan'
  let defaultFileName = `Laporan_${jenis}_TA${year}_${monthLabel}${suffixMode}.pdf`

  if (jenis === 'bku') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderBkuPage(doc, autoTable, scoped, monthIndex, cutoffInfo, false)
    reportTitle = `Buku Kas Umum (BKU) ${tipeLaporan === 'pertengahan' ? 'Pertengahan ' : ''}- ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `BKU_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'bku_triwulan') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: [215, 330] })
    renderBkuPage(doc, autoTable, scoped, monthIndex, cutoffInfo, true)
    reportTitle = `Buku Kas Umum Triwulan - ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `BKU_Triwulan_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'bku_sub_kegiatan') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderBkuSubKegPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    reportTitle = `Buku Kas Umum Per Sub Kegiatan - ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `BKU_SubKeg_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'realisasi') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderRealisasiPage(doc, autoTable, scoped, cutoffInfo)
    reportTitle = `Laporan Realisasi Anggaran - TA ${year}${tipeLaporan === 'pertengahan' ? ` (s.d ${formatTanggal(cutoffInfo.cutoffDateStr)})` : ''}`
    defaultFileName = `Laporan_Realisasi_Anggaran_${year}${suffixMode}.pdf`
  } else if (jenis === 'realisasi_triwulan') {
    doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' })
    renderRealisasiTriwulanPage(doc, autoTable, scoped)
    reportTitle = `Laporan Realisasi Anggaran Per Triwulan - TA ${year}`
    defaultFileName = `Laporan_Realisasi_Triwulan_${year}.pdf`
  } else if (jenis === 'lpj' || jenis === 'lpj_administratif') {
    doc = new jsPDF({ orientation: 'l', unit: 'mm', format: [330, 215] })
    renderLPJAdministratifPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    reportTitle = `LPJ Administratif ${tipeLaporan === 'pertengahan' ? 'Pertengahan ' : ''}- ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `LPJ_Administratif_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'lpj_periode') {
    doc = new jsPDF({ orientation: 'l', unit: 'mm', format: [330, 215] })
    renderLPJPeriodePage(doc, autoTable, scoped, monthIndex, cutoffInfo, options.tanggalPertengahan || options.tanggalLaporan)
    reportTitle = `LPJ Periode (Periode 1 & Periode 2) - ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `LPJ_Periode_${monthLabel}_${year}.pdf`
  } else if (jenis === 'pajak' || jenis === 'buku_pembantu_pajak') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderBukuPembantuPajakPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    reportTitle = `Buku Pembantu Pajak ${tipeLaporan === 'pertengahan' ? 'Pertengahan ' : ''}- ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `Buku_Pembantu_Pajak_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'bank' || jenis === 'buku_simpanan_bank') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: [215, 330] })
    renderBukuSimpananBankPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    reportTitle = `Buku Simpanan Bank ${tipeLaporan === 'pertengahan' ? 'Pertengahan ' : ''}- ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `Buku_Simpanan_Bank_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'buku_pembantu_rekening') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderBukuPembantuRekeningPage(doc, autoTable, scoped, cutoffInfo)
    reportTitle = `Buku Pembantu Per Rincian Objek Belanja - TA ${year}`
    defaultFileName = `Buku_Pembantu_Rekening_${year}${suffixMode}.pdf`
  } else if (jenis === 'rekap_bulanan') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderRekapBulananPage(doc, autoTable, scoped)
    reportTitle = `Rekapitulasi Penerimaan & Pengeluaran Bulanan - TA ${year}`
    defaultFileName = `Rekap_Bulanan_${year}.pdf`
  } else if (jenis === 'rppua' || jenis === 'rppua_2') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderRppuaPage(doc, autoTable, scoped, monthIndex, cutoffInfo, jenis === 'rppua_2')
    reportTitle = `RPPUA${jenis === 'rppua_2' ? ' (Bulanan 2)' : ''} s.d ${formatTanggal(cutoffInfo.cutoffDateStr)}`
    defaultFileName = `${jenis.toUpperCase()}_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'rppup' || jenis === 'rppup_2') {
    doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' })
    renderRppupPage(doc, autoTable, scoped, monthIndex, cutoffInfo, jenis === 'rppup_2')
    reportTitle = `RPPUP${jenis === 'rppup_2' ? ' (Bulanan 2)' : ''} s.d ${formatTanggal(cutoffInfo.cutoffDateStr)}`
    defaultFileName = `${jenis.toUpperCase()}_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'register_kas' || jenis === 'register_kas_2') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderRegisterKasPage(doc, scoped, monthIndex, cutoffInfo, jenis === 'register_kas_2')
    reportTitle = `Register Penutupan Kas${jenis === 'register_kas_2' ? ' (Bulanan 2)' : ''} - ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `${jenis === 'register_kas_2' ? 'Register_Penutupan_Kas_2' : 'Register_Penutupan_Kas'}_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'ba_pemeriksaan_kas') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: [215, 330] })
    renderBeritaAcaraKasPage(doc, autoTable, scoped, monthIndex, cutoffInfo, 'pemeriksaan')
    reportTitle = `Berita Acara Pemeriksaan Kas - ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `BA_Pemeriksaan_Kas_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'ba_penutupan_kas') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: [215, 330] })
    renderBeritaAcaraKasPage(doc, autoTable, scoped, monthIndex, cutoffInfo, 'penutupan')
    reportTitle = `Berita Acara Penutupan Kas - ${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year}`
    defaultFileName = `BA_Penutupan_Kas_${monthLabel}${suffixMode}_${year}.pdf`
  } else if (jenis === 'lengkap') {
    doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
    renderBkuPage(doc, autoTable, scoped, monthIndex, cutoffInfo, false)
    doc.addPage('a4', 'p'); renderRealisasiPage(doc, autoTable, scoped, cutoffInfo)
    doc.addPage('a4', 'p'); renderBukuPembantuPajakPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    doc.addPage([215, 330], 'p'); renderBukuSimpananBankPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    doc.addPage('a4', 'p'); renderRppuaPage(doc, autoTable, scoped, monthIndex, cutoffInfo, false)
    doc.addPage('a4', 'l'); renderRppupPage(doc, autoTable, scoped, monthIndex, cutoffInfo, false)
    doc.addPage('a4', 'p'); renderRegisterKasPage(doc, scoped, monthIndex, cutoffInfo, false)
    doc.addPage([215, 330], 'p'); renderBeritaAcaraKasPage(doc, autoTable, scoped, monthIndex, cutoffInfo, 'pemeriksaan')
    doc.addPage([330, 215], 'l'); renderLPJAdministratifPage(doc, autoTable, scoped, monthIndex, cutoffInfo)
    doc.addPage([330, 215], 'l'); renderLPJPeriodePage(doc, autoTable, scoped, monthIndex, cutoffInfo, options.tanggalPertengahan || options.tanggalLaporan)
    reportTitle = `Bundel Laporan Resmi Lengkap (${tipeLaporan === 'pertengahan' ? 'Pertengahan Bulan ' : ''}${cutoffInfo.lastDay} ${BULAN_TITLE[monthIndex]} ${year})`
    defaultFileName = `Bundel_Laporan_Lengkap_${monthLabel}${suffixMode}_${year}.pdf`
  } else {
    throw new Error(`Jenis laporan PDF "${jenis}" belum tersedia.`)
  }

  const arrayBuffer = doc.output('arraybuffer')
  return {
    buffer: Buffer.from(arrayBuffer),
    defaultFileName,
    pageCount: doc.getNumberOfPages(),
    reportTitle,
    cutoffDateStr: cutoffInfo.cutoffDateStr,
    tipeLaporan
  }
}

module.exports = {
  generateOfficialPdfBuffer,
  resolveCutoffDate
}
