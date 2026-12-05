# Spesifikasi: Karyawan Bebas Absen Hari Sabtu

Status: **aktif di produksi** sejak 5 Des 2026 (PR #2).

## Tujuan

Kategori kedua di **Admin Panel → Data → Bebas absen & karyawan harian**,
di samping daftar "Karyawan bebas absen mesin" (NF) yang sudah ada.
Karyawan di daftar ini **tidak wajib absen di hari Sabtu**.

## Aturan

| Kondisi baris mesin (db_absen)                                   | Hasil |
| ---------------------------------------------------------------- | ----- |
| Sabtu, tanpa scan masuk & pulang, simbol A / AC / kosong / NF     | **O** (Off) |
| Sabtu dengan scan (H, T, So, ...)                                | tidak diubah |
| Sabtu Cuti, Sakit, Ijin, Dinas Luar, O asli dari mesin           | tidak diubah |
| Hari selain Sabtu                                                | tidak diubah |

- Hanya berlaku untuk karyawan yang **terdaftar** di daftar Sabtu,
  berstatus **aktif**, dan tanggalnya di dalam periode **Mulai–Selesai**
  (kosong = seterusnya / sejak awal).
- Pencocokan karyawan: `karyawan_bebas_sabtu.payroll` = `db_absen.nik`
  (tanpa beda huruf besar/kecil).
- Karyawan yang ada di daftar NF **dan** daftar Sabtu: Sabtu tanpa scan
  menjadi **O** (aturan Sabtu menang). Hari kerja lain tetap NF.
- Jam masuk/pulang tidak diisi.
- Berlaku juga untuk **impor data mesin berikutnya** (lewat trigger).
- Karyawan dikeluarkan dari daftar, dinonaktifkan, atau periodenya
  dipersempit: O buatan daftar ini dikembalikan ke **A** (atau **NF**
  bila karyawan juga ada di daftar NF dan harinya hari kerja).

## Database (migrasi `supabase/migrations/20261205120000_bebas_sabtu.sql`)

- Tabel `karyawan_bebas_sabtu`: `payroll` (PK), `nama`, `mulai`,
  `selesai`, `keterangan`, `aktif`, `diperbarui_pada`, `diperbarui_oleh`.
  RLS aktif; hanya ditulis Edge Function (service role).
- Kolom `db_absen.bebas_sabtu boolean default false`: penanda O buatan
  master Sabtu. Diperlukan karena mesin juga mengeluarkan O, jadi tanpa
  penanda O buatan tidak bisa dibedakan dari O asli. Indeks parsial
  `db_absen_bebas_sabtu_idx (nik) where bebas_sabtu`.
- Fungsi `bebas_sabtu_berlaku(nik, tanggal)`: true bila tanggal hari
  Sabtu dan karyawan ada di daftar (aktif, dalam periode).
- Fungsi `_bebas_sabtu_calon(symbol, masuk, pulang)`: baris tanpa scan
  dengan simbol A/AC/kosong/NF.
- Trigger `db_absen_bebas` (fungsi `_db_absen_bebas_trg`) kini menangani
  kedua master: **Sabtu dulu, lalu NF**. Ikut terpicu pada perubahan
  kolom `bebas_sabtu`.
- Fungsi `terapkan_bebas_sabtu(p_nik)`: menerapkan ulang ke data lama
  (`null` = semua karyawan). Mengembalikan
  `{ diganti, dikembalikan }`.

## Edge Function `master-role`

- `bebas_semua`: kini juga mengembalikan `sabtu` (daftar), `hariSabtu`
  (jumlah Sabtu yang diubah ke O per payroll), dan `sabtuBelumSiap`
  (true bila tabel belum ada; halaman tetap terbuka).
- `simpan_sabtu { sabtu }`: upsert satu karyawan lalu
  `terapkan_bebas_sabtu(payroll)`.
- `hapus_sabtu { payroll }`: hapus lalu `terapkan_bebas_sabtu(payroll)`.
- Hanya Admin pusat (sama seperti aksi bebas absen lainnya).

## Frontend (`src/screens/BebasAbsenPanel.js`)

- Tabel kedua **Karyawan bebas absen hari Sabtu**, di bawah tabel NF:
  kolom Karyawan, Berlaku, Simbol (O), "Sabtu jadi O", tombol ubah/hapus.
- Tombol **Tambah karyawan** membuka form yang sama dengan NF (cari
  karyawan, payroll, nama, mulai, selesai, keterangan, aktif).
- Kotak info di atas halaman menjelaskan kedua aturan.
- Setelah simpan/hapus, rekap Apps Script disegarkan
  (`segarkan_master_role` dengan `bebasBerubah: true`).

## Pengujian

Migrasi diuji di Postgres 16 lokal:
Sabtu Alpa → O; Sabtu ber-scan tetap H; Jumat tetap A; Cuti tetap;
O asli mesin tidak tersentuh; periode dipersempit / nonaktif → kembali
A (atau NF); impor ulang (hapus + insert) tetap menjadi O.
Build frontend (`react-scripts build`) berhasil.

## Deploy (sudah dilakukan 5 Des 2026)

1. Migrasi dijalankan di Supabase produksi (`owbibqqaoeyrnatzqgso`)
   lewat SQL Editor.
2. Edge Function `master-role` di-deploy ulang (versi 5).
3. Frontend ikut build Vercel dari `main`.

---

# Spesifikasi: Periode Impor AutoAbsen Tanggal 20 s/d 20 (5 Des 2026)

## Aturan
- Periode impor per bulan = tanggal **20** s/d tanggal **20** bulan berikutnya
  (dulu 21 s/d 20). Contoh pada 5 Des 2026: periode berjalan 20/11–05/12,
  periode lalu 20/10–20/11. Tanggal 20 ikut di dua periode (akhir periode lalu
  dan awal periode berjalan); impor mode tambah+perbarui tidak menggandakan baris.
- Berlaku untuk semua yang memakai `PeriodeBerjalan` di `autoabsen/umum.ps1`:
  tombol `/impor` dan `/btr` di Telegram (Periode berjalan / Periode lalu),
  serta rentang bawaan `jalankan.ps1` dan `impor_btr.ps1` bila tanpa tanggal.
- `otomasi_att.ps1` (Kalkulasi di Att) memakai awal periode yang sama (tgl 20)
  supaya tanggal 20 ikut dihitung sebelum diimpor.
- Periode absensi di aplikasi web (tabel/menu Periode) **tidak** diubah.

## Deploy
Setelah merge ke `main`, kirim `/perbarui` di grup Monitor absen lalu tekan
**Terapkan**; bot menyala ulang sendiri karena `umum.ps1` berubah.
