# BendaharaApp MCP Server (`Read, Audit, Export & Input`) untuk Hermes AI

Server Model Context Protocol (MCP) portabel yang menghubungkan **Hermes AI** (maupun agent MCP lainnya) ke database **BendaharaApp** untuk membaca data keuangan, menjalankan audit, mengunduh laporan (`.xlsx`, `.csv`, `.json`), serta menginput transaksi penerimaan dan pengeluaran dengan validasi pagu, RAK, saldo kas, dan periode kunci BKU.

## 13 Tools yang Tersedia

### A. Tools Pembacaan & Audit (Read-Only)
1. `get_ringkasan_bku` — Pagu DPA, Realisasi Belanja, Sisa Pagu, Saldo Kas Bendahara (`UP/GU - GU`), dan posisi Pajak.
2. `get_pagu_dan_realisasi` — Rincian Pagu, Realisasi, Sisa, dan % serapan per Sub Kegiatan, Kode Rekening, dan Komponen Belanja.
3. `check_rak_bulanan` — Cek batas RAK bulanan & akumulatif s.d bulan tertentu dibanding realisasi aktual.
4. `search_transaksi_pengeluaran` — Pencarian transaksi belanja berdasarkan kata kunci, bulan, jenis (`GU/UP/TU/LS`), atau sub kegiatan.
5. `get_rincian_item_belanja` — Detail per item barang/jasa (`pengeluaran_rincian`) beserta volume, satuan, dan harga satuan.
6. `search_transaksi_penerimaan` — Daftar SP2D (`UP/GU/TU/LS`) dan pungutan pajak (`Pajak`/`Pajak LS`).
7. `get_rekap_pajak` — Rekapitulasi Pungut vs Setor per jenis pajak (`PPN`, `PPh 21`, `PPh 22`, `PPh 23`, `PPh Pasal 4 Ayat 2`).
8. `audit_keuangan_lengkap` — Audit 6 dimensi (Salah Kode Rekening, Tanpa No. Bukti, Transaksi Ganda, Kewajiban Pajak >= 2 Juta, Overbudget Pagu, Pajak Belum Setor) + Skor Kesehatan 0-100.
9. `simulate_rencana_belanja` — Simulasi kecukupan Pagu DPA, RAK, dan Saldo Kas untuk rencana belanja baru.
10. `get_info_instansi_dan_periode` — Profil SKPD/Unit Kerja, Pejabat Penandatangan, Tahun Anggaran, dan Periode BKU Terkunci.

### B. Tool Download / Ekspor Laporan
11. `download_laporan_keuangan` — Mengekspor laporan keuangan (`lengkap`, `bku`, `realisasi`, `pajak`, `pengeluaran`, `penerimaan`) dalam format `.xlsx` (multi-sheet Excel), `.csv`, atau `.json` ke folder `exports/` (juga dapat diunduh langsung via `GET /reports/download`).

### C. Tools Input Transaksi (Dengan Validasi BKU & Pagu)
12. `input_transaksi_penerimaan` — Mencatat transaksi penerimaan baru (`UP`, `GU`, `TU`, `LS`, `Pajak`, `Pajak LS`) termasuk pungutan pajak PPN/PPh LS dan opsi `langsung_bayar` otomatis.
13. `input_transaksi_pengeluaran` — Mencatat transaksi pengeluaran baru (`GU`, `UP`, `TU`, `KKPD`, `LS`, `Pajak`, `Pajak LS`) lengkap dengan daftar `rincian`, resolusi kode rekening otomatis, validasi bulan terkunci, pagu DPA, RAK, dan saldo kas.

---

## Cara Menjalankan di Server Hermes AI

### Opsi A: Menggunakan Node.js / PM2 (Langsung)
Salin folder `mcp-server/` ke server Anda, lalu jalankan:

```bash
cd mcp-server
cp .env.example .env
# Edit .env dan isi SUPABASE_URL, SUPABASE_ANON_KEY, dan MCP_API_KEY (opsional)
nano .env

npm install --omit=dev
npm run http
# Atau dengan PM2 agar tetap berjalan di background:
pm2 start index.js --name bendahara-mcp -- --http
```

### Opsi B: Menggunakan Docker Compose
```bash
cd mcp-server
cp .env.example .env
# Edit .env
docker compose up -d --build
```

---

## Cara Menghubungkan ke Hermes AI

### 1. MCP Streamable HTTP (Direkomendasikan)
- **URL**: `http://<IP-SERVER-ANDA>:3100/mcp`
- **Header (jika `MCP_API_KEY` diisi)**: `Authorization: Bearer <MCP_API_KEY>`

### 2. MCP HTTP+SSE (Legacy SSE Transport)
- **SSE URL**: `http://<IP-SERVER-ANDA>:3100/sse` (atau `/sse?api_key=<MCP_API_KEY>`)

### 3. Download Laporan Langsung via HTTP (`GET /reports/download`)
```bash
curl -o Laporan_BKU.xlsx "http://<IP-SERVER-ANDA>:3100/reports/download?jenis_laporan=lengkap&tahun_anggaran=2026&bulan=11&format=xlsx"
```

### 4. OpenAI Function Calling / REST API Bridge
- **Daftar Schema Tools OpenAI**: `GET http://<IP-SERVER-ANDA>:3100/tools?format=openai`
- **Eksekusi Tool**:
  ```bash
  curl -X POST http://<IP-SERVER-ANDA>:3100/tools/call \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer <MCP_API_KEY>" \
    -d '{"name": "download_laporan_keuangan", "arguments": {"jenis_laporan": "lengkap", "tahun_anggaran": 2026, "format": "xlsx"}}'
  ```

### 5. MCP Stdio (Jika berjalan di 1 mesin yang sama dengan Hermes AI)
```json
{
  "mcpServers": {
    "bendahara-app": {
      "command": "node",
      "args": ["/path/to/mcp-server/index.js", "--stdio"],
      "env": {
        "SUPABASE_URL": "https://your-project.supabase.co",
        "SUPABASE_ANON_KEY": "your-anon-key"
      }
    }
  }
}
```
