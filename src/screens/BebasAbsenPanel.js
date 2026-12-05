// =====================================================================
// MASTER KARYAWAN BEBAS ABSEN MESIN — Admin Panel (24 Okt 2026)
//
// Karyawan yang tidak wajib absen di mesin fingerprint. Pada hari kerja
// (baris mesin berjam kerja) tanpa scan yang oleh mesin ditandai Alpa,
// simbolnya diganti NF dan dihitung MASUK — di Rekap, Board, DB_FIX,
// Sinkron GSheet, ABSEN-EMAIL, dan dashboard karyawan.
//
// Datanya: tabel karyawan_bebas_absen di Supabase, ditulis lewat Edge
// Function `master-role` (aksi bebas_semua / simpan_bebas / hapus_bebas).
// Penerapan ke db_absen dilakukan database (trigger + terapkan_bebas_absen),
// termasuk untuk impor data mesin berikutnya.
//
// Kategori kedua (5 Des 2026): karyawan bebas absen HARI SABTU — Sabtu
// tanpa scan yang oleh mesin ditandai Alpa menjadi O (Off). Tabel
// karyawan_bebas_sabtu, aksi simpan_sabtu / hapus_sabtu, fungsi database
// terapkan_bebas_sabtu.
// =====================================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { UserCheck, CalendarOff, Plus, Pencil, Trash2, Loader2, RefreshCcw, AlertTriangle, CheckCircle2, X, Info, Search, CalendarCheck } from 'lucide-react';
import { SUPABASE_URL, SUPABASE_ANON_KEY, SCRIPT_URL } from '../config/constants';

// Dua kategori bebas absen. `jenis` ikut di state form.
const JENIS = {
  nf: {
    simbol: 'NF', judul: 'Karyawan bebas absen mesin', pilihan: 'Bebas absen mesin', ringkas: 'Hari kerja tanpa scan = NF (masuk)', kolomHari: 'Hari NF', ikon: UserCheck, warnaIkon: 'text-violet-600',
    lencana: 'border-violet-200 bg-violet-50 text-violet-700', aksiSimpan: 'simpan_bebas', aksiHapus: 'hapus_bebas', kunciData: 'bebas',
    kunciHari: 'hariNf', kunciMuatan: 'bebas', ketBawaan: 'Tidak absen mesin, dihitung masuk hari kerja',
    judulForm: 'Tambah karyawan bebas absen', judulUbah: 'Ubah karyawan bebas absen mesin', asal: 'A (Alpa)',
  },
  sabtu: {
    simbol: 'O', judul: 'Karyawan bebas absen hari Sabtu', pilihan: 'Bebas absen hari Sabtu', ringkas: 'Sabtu tanpa scan = O (Off)', kolomHari: 'Sabtu jadi O', ikon: CalendarOff, warnaIkon: 'text-amber-600',
    lencana: 'border-amber-200 bg-amber-50 text-amber-700', aksiSimpan: 'simpan_sabtu', aksiHapus: 'hapus_sabtu', kunciData: 'sabtu',
    kunciHari: 'hariSabtu', kunciMuatan: 'sabtu', ketBawaan: 'Tidak wajib absen hari Sabtu, Sabtu tanpa scan = Off',
    judulForm: 'Tambah karyawan bebas absen Sabtu', judulUbah: 'Ubah karyawan bebas absen Sabtu', asal: 'A (Alpa) lagi',
  },
};
const kosong = (jenis = 'nf') => ({ jenis, payroll: '', nama: '', mulai: '', selesai: '', keterangan: JENIS[jenis].ketBawaan, aktif: true, baru: true });
const tampilTgl = (t) => (t ? String(t).split('-').reverse().join('/') : '');

export default function BebasAbsenPanel({ user, fetchApi }) {
  const [data, setData] = useState(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState('');
  const [pesan, setPesan] = useState(null);
  const [form, setForm] = useState(null);
  const [cari, setCari] = useState('');
  const [kategori, setKategori] = useState('nf');
  const [menyimpan, setMenyimpan] = useState(false);
  const [formHarian, setFormHarian] = useState(null);
  const [cariHarian, setCariHarian] = useState('');

  const panggil = useCallback(async (muatan) => {
    const res = await fetch(SUPABASE_URL.replace(/\/+$/, '') + '/functions/v1/master-role', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
      body: JSON.stringify({ ...muatan, token: (user && user.token) || '', oleh: (user && user.nama) || '' }),
    });
    let j = null;
    try { j = await res.json(); } catch (e) { j = null; }
    if (!j) throw new Error('Jawaban server tidak terbaca (HTTP ' + res.status + ').');
    if (j.result !== 'success') throw new Error(j.message || 'Gagal.');
    return j;
  }, [user]);

  const muat = useCallback(async () => {
    setMemuat(true); setGalat('');
    try { setData(await panggil({ aksi: 'bebas_semua' })); }
    catch (e) { setGalat(e.message); }
    finally { setMemuat(false); }
  }, [panggil]);

  useEffect(() => { muat(); }, [muat]);

  // Minta Apps Script membuang simpanan rekap & indeks statistik.
  const segarkanRekap = useCallback(async () => {
    try {
      const f = fetchApi || fetch;
      const r = await f(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'segarkan_master_role', bebasBerubah: true }) });
      const j = await r.json();
      return j && j.result === 'success';
    } catch (e) { return false; }
  }, [fetchApi]);

  const selesai = async (teks, hasil, jenis = 'nf') => {
    const ok = await segarkanRekap();
    const rinci = hasil ? ` (${hasil.diganti || 0} hari diubah ke ${JENIS[jenis].simbol}, ${hasil.dikembalikan || 0} hari dikembalikan ke A)` : '';
    setPesan({ jenis: 'ok', teks: teks + rinci + (ok ? '. Rekap dihitung ulang.' : '. Rekap ikut diperbarui saat dibuka berikutnya.') });
    await muat();
  };

  const simpan = async (e) => {
    e.preventDefault();
    setMenyimpan(true); setPesan(null);
    try {
      const J = JENIS[form.jenis || 'nf'];
      const { jenis, baru, ...isi } = form;
      const j = await panggil({ aksi: J.aksiSimpan, [J.kunciMuatan]: isi });
      setForm(null);
      await selesai(`${form.nama || form.payroll} tersimpan`, j.terapkan, form.jenis || 'nf');
    } catch (err) { setPesan({ jenis: 'galat', teks: err.message }); }
    finally { setMenyimpan(false); }
  };

  const hapus = async (b, jenis = 'nf') => {
    const J = JENIS[jenis];
    if (!window.confirm(`Keluarkan ${b.nama || b.payroll} dari daftar "${J.judul}"? Hari ${J.simbol} buatan daftar ini akan kembali menjadi ${J.asal}.`)) return;
    setPesan(null);
    try {
      const j = await panggil({ aksi: J.aksiHapus, payroll: b.payroll });
      await selesai(`${b.nama || b.payroll} dikeluarkan`, j.terapkan, jenis);
    } catch (err) { setPesan({ jenis: 'galat', teks: err.message }); }
  };

  // --- Karyawan harian: HARI KERJA di file DB_ABSEN = jumlah hari masuk ---
  const terapkanHarian = useCallback(async () => {
    try {
      const f = fetchApi || fetch;
      const r = await f(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'segarkan_master_role', harianBerubah: true }) });
      const j = await r.json();
      return j && j.result === 'success';
    } catch (e) { return false; }
  }, [fetchApi]);

  const simpanHarian = async (e) => {
    e.preventDefault();
    setMenyimpan(true); setPesan(null);
    try {
      await panggil({ aksi: 'simpan_harian', harian: formHarian });
      setFormHarian(null);
      const ok = await terapkanHarian();
      setPesan({ jenis: 'ok', teks: `${formHarian.nama || formHarian.payroll} tersimpan sebagai karyawan harian` + (ok ? '. GSheet disinkron ulang sebentar lagi.' : '. Berlaku pada sinkron GSheet berikutnya.') });
      await muat();
    } catch (err) { setPesan({ jenis: 'galat', teks: err.message }); }
    finally { setMenyimpan(false); }
  };

  const hapusHarian = async (h) => {
    if (!window.confirm(`Keluarkan ${h.nama || h.payroll} dari daftar karyawan harian?`)) return;
    setPesan(null);
    try {
      await panggil({ aksi: 'hapus_harian', payroll: h.payroll });
      const ok = await terapkanHarian();
      setPesan({ jenis: 'ok', teks: `${h.nama || h.payroll} dikeluarkan dari karyawan harian` + (ok ? '.' : '. Berlaku pada sinkron berikutnya.') });
      await muat();
    } catch (err) { setPesan({ jenis: 'galat', teks: err.message }); }
  };

  const bebas = useMemo(() => (data && data.bebas) || [], [data]);
  const sabtu = useMemo(() => (data && data.sabtu) || [], [data]);
  const harian = useMemo(() => (data && data.harian) || [], [data]);
  const karyawan = useMemo(() => (data && data.karyawan) || [], [data]);
  const petaKaryawan = useMemo(() => {
    const m = {};
    karyawan.forEach((k) => { if (k.no_payroll) m[String(k.no_payroll).toUpperCase()] = k; });
    return m;
  }, [karyawan]);

  const saran = useMemo(() => {
    const q = cari.trim().toLowerCase();
    if (!q || !form || !form.baru) return [];
    const daftarIni = form.jenis === 'sabtu' ? sabtu : bebas;
    const sudah = new Set(daftarIni.map((b) => String(b.payroll).toUpperCase()));
    return karyawan.filter((k) => k.no_payroll && !sudah.has(String(k.no_payroll).toUpperCase())
      && (String(k.nama || '').toLowerCase().includes(q) || String(k.no_payroll).toLowerCase().includes(q))).slice(0, 8);
  }, [cari, karyawan, bebas, sabtu, form]);

  const saranHarian = (() => {
    const q = cariHarian.trim().toLowerCase();
    if (!q || !formHarian || !formHarian.baru) return [];
    const sudah = new Set(harian.map((h) => String(h.payroll).toUpperCase()));
    return karyawan.filter((k) => k.no_payroll && !sudah.has(String(k.no_payroll).toUpperCase())
      && (String(k.nama || '').toLowerCase().includes(q) || String(k.no_payroll).toLowerCase().includes(q))).slice(0, 8);
  })();

  const tabelBebas = (jenis, daftar) => {
    const J = JENIS[jenis];
    const Ikon = J.ikon;
    const hari = (data && data[J.kunciHari]) || {};
    return (
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50/60 px-4 py-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pilih kategori</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.keys(JENIS).map((kunci) => {
              const K = JENIS[kunci];
              const IkonK = K.ikon;
              const jumlah = ((data && data[K.kunciData]) || []).length;
              const dipilih = kunci === jenis;
              return (
                <button key={kunci} type="button" onClick={() => setKategori(kunci)} aria-pressed={dipilih}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${dipilih ? 'border-slate-900 bg-white shadow-sm ring-1 ring-slate-900' : 'border-slate-200 bg-white/70 hover:border-slate-300 hover:bg-white'}`}>
                  <IkonK className={`h-5 w-5 shrink-0 ${K.warnaIkon}`} strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-slate-800">{K.pilihan}</div>
                    <div className="text-[11px] text-slate-500">{K.ringkas}</div>
                  </div>
                  <span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${K.lencana}`}>{K.simbol}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">{jumlah}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <Ikon className={`h-[18px] w-[18px] ${J.warnaIkon}`} strokeWidth={1.75} />
            <h3 className="text-[14px] font-semibold text-slate-900">{J.judul}</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">{daftar.length}</span>
          </div>
          <div className="flex gap-2">
            <button onClick={muat} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50">
              <RefreshCcw className={`h-3.5 w-3.5 ${memuat ? 'animate-spin' : ''}`} /> Muat ulang
            </button>
            <button onClick={() => { setForm(kosong(jenis)); setCari(''); }} disabled={jenis === 'sabtu' && data && data.sabtuBelumSiap}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
              <Plus className="h-3.5 w-3.5" /> Tambah karyawan
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Karyawan</th>
                <th className="px-3 py-2 text-left font-medium">Berlaku</th>
                <th className="px-3 py-2 text-center font-medium">Simbol</th>
                <th className="px-3 py-2 text-right font-medium">{J.kolomHari}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {daftar.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">Belum ada karyawan.</td></tr>
              )}
              {daftar.map((b) => {
                const k = petaKaryawan[String(b.payroll).toUpperCase()];
                return (
                  <tr key={b.payroll} className={b.aktif ? '' : 'opacity-50'}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{b.nama || (k && k.nama) || '-'}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        <code className="rounded bg-slate-100 px-1">{b.payroll}</code>
                        {k && <> · {k.divisi || '-'} · {k.lokasi || '-'}</>}
                        {!k && <span className="ml-1 text-amber-600">payroll tidak ada di data karyawan</span>}
                        {!b.aktif && <span className="ml-1 rounded bg-rose-100 px-1.5 text-[10px] text-rose-700">nonaktif</span>}
                      </div>
                      {b.keterangan && <div className="mt-0.5 text-[11px] text-slate-400">{b.keterangan}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {b.mulai || b.selesai ? `${b.mulai ? tampilTgl(b.mulai) : 'awal'} – ${b.selesai ? tampilTgl(b.selesai) : 'seterusnya'}` : 'Seterusnya'}
                    </td>
                    <td className="px-3 py-2.5 text-center"><span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${J.lencana}`}>{J.simbol}</span></td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{hari[String(b.payroll).toUpperCase()] || 0}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex gap-1">
                        <button onClick={() => setForm({ ...b, jenis, mulai: b.mulai || '', selesai: b.selesai || '' })} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" title="Ubah"><Pencil className="h-3.5 w-3.5" /></button>
                        <button onClick={() => hapus(b, jenis)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title="Keluarkan"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  if (memuat && !data) {
    return <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Memuat daftar…</div>;
  }
  if (galat && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">
        <p className="font-semibold">Daftar bebas absen tidak bisa dimuat</p>
        <p className="mt-1 text-[13px]">{galat}</p>
        <button onClick={muat} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"><RefreshCcw className="h-3.5 w-3.5" /> Coba lagi</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-[12.5px] leading-relaxed text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div>
          {kategori === 'sabtu' ? (
            <>
              Karyawan di daftar <b>bebas absen hari Sabtu</b> tidak wajib absen di hari Sabtu. Sabtu yang di mesin tidak ada scan (Alpa)
              otomatis menjadi <b className="rounded bg-white px-1">O</b> (Off) — juga untuk impor data mesin berikutnya. Sabtu dengan scan, Cuti, Sakit, Ijin, Dinas Luar, dan hari selain Sabtu tidak diubah.
            </>
          ) : (
            <>
              Karyawan di daftar <b>bebas absen mesin</b> tidak wajib absen mesin. Setiap <b>hari kerja</b> yang di mesin tertulis Alpa tanpa scan
              otomatis menjadi <b className="rounded bg-white px-1">NF</b> dan <b>dihitung masuk</b> — termasuk untuk impor data mesin berikutnya.
              Hari Off, Cuti, Sakit, Ijin, Dinas Luar, dan hari dengan scan tidak diubah.
            </>
          )}
        </div>
      </div>

      {pesan && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-[13px] ${pesan.jenis === 'ok' ? 'border border-emerald-200 bg-emerald-50 text-emerald-800' : 'border border-rose-200 bg-rose-50 text-rose-700'}`}>
          {pesan.jenis === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span className="flex-1">{pesan.teks}</span>
          <button onClick={() => setPesan(null)} aria-label="Tutup"><X className="h-4 w-4 opacity-60" /></button>
        </div>
      )}

      {kategori === 'sabtu' && data && data.sabtuBelumSiap && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Daftar bebas absen hari Sabtu belum aktif di database (migrasi <code>20261205120000_bebas_sabtu.sql</code> belum dijalankan).</span>
        </div>
      )}
      {tabelBebas(kategori, kategori === 'sabtu' ? sabtu : bebas)}

      {/* KARYAWAN HARIAN */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <CalendarCheck className="h-[18px] w-[18px] text-emerald-600" strokeWidth={1.75} />
            <h3 className="text-[14px] font-semibold text-slate-900">Karyawan harian</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">{harian.length}</span>
          </div>
          <button onClick={() => { setFormHarian({ payroll: '', nama: '', keterangan: 'Harian: HARI KERJA = jumlah hari masuk', aktif: true, baru: true }); setCariHarian(''); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
            <Plus className="h-3.5 w-3.5" /> Tambah karyawan
          </button>
        </div>
        <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-[12px] text-slate-500">
          Di file DB_ABSEN (ABSENSI-email), kolom <b>HARI KERJA</b> karyawan ini diisi <b>jumlah hari masuk</b> (hari ada scan, atau DL/online/NF) — masuk 16 hari terbaca 16.
          Payroll harus sama dengan kolom PAYROLL di sheet ABSENSI (untuk OB Lapangan = No.Akun mesin).
        </p>
        <div className="divide-y divide-slate-100">
          {harian.length === 0 && <div className="px-4 py-6 text-center text-[12.5px] text-slate-400">Belum ada karyawan harian.</div>}
          {harian.map((h) => (
            <div key={h.payroll} className={`flex flex-wrap items-center gap-3 px-4 py-2.5 text-[12.5px] ${h.aktif ? '' : 'opacity-50'}`}>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11.5px]">{h.payroll}</code>
              <div className="min-w-[140px] flex-1">
                <div className="font-medium text-slate-800">{h.nama || '-'}</div>
                {h.keterangan && <div className="text-[11px] text-slate-400">{h.keterangan}</div>}
              </div>
              {!h.aktif && <span className="rounded bg-rose-100 px-1.5 text-[10px] text-rose-700">nonaktif</span>}
              <div className="inline-flex gap-1">
                <button onClick={() => setFormHarian({ ...h })} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" title="Ubah"><Pencil className="h-3.5 w-3.5" /></button>
                <button onClick={() => hapusHarian(h)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title="Keluarkan"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {formHarian && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={() => !menyimpan && setFormHarian(null)}>
          <form onSubmit={simpanHarian} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-slate-900">{formHarian.baru ? 'Tambah karyawan harian' : 'Ubah karyawan harian'}</h3>
              <button type="button" onClick={() => setFormHarian(null)}><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="space-y-3.5 text-[13px]">
              {formHarian.baru && (
                <div className="relative">
                  <span className="text-[12px] font-medium text-slate-600">Cari karyawan (opsional)</span>
                  <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2">
                    <Search className="h-4 w-4 text-slate-400" />
                    <input value={cariHarian} onChange={(e) => setCariHarian(e.target.value)} placeholder="Nama atau payroll" className="flex-1 outline-none" />
                  </div>
                  {saranHarian.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                      {saranHarian.map((k) => (
                        <button type="button" key={k.id} onClick={() => { setFormHarian({ ...formHarian, payroll: String(k.no_payroll).toUpperCase(), nama: k.nama }); setCariHarian(''); }}
                          className="block w-full px-3 py-2 text-left hover:bg-slate-50">
                          <div className="text-[13px] text-slate-800">{k.nama}</div>
                          <div className="text-[11px] text-slate-500">{k.no_payroll} · {k.divisi || '-'} · {k.lokasi || '-'}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Payroll</span>
                  <input value={formHarian.payroll} disabled={!formHarian.baru} required onChange={(e) => setFormHarian({ ...formHarian, payroll: e.target.value.toUpperCase().trim() })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono disabled:bg-slate-50" />
                </label>
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Nama</span>
                  <input value={formHarian.nama} onChange={(e) => setFormHarian({ ...formHarian, nama: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
              </div>
              <label className="block">
                <span className="text-[12px] font-medium text-slate-600">Keterangan</span>
                <input value={formHarian.keterangan || ''} onChange={(e) => setFormHarian({ ...formHarian, keterangan: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="flex items-center gap-2 text-[12px] text-slate-600">
                <input type="checkbox" checked={formHarian.aktif !== false} onChange={(e) => setFormHarian({ ...formHarian, aktif: e.target.checked })} /> Aktif
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setFormHarian(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] text-slate-600">Batal</button>
              <button type="submit" disabled={menyimpan || !formHarian.payroll} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">
                {menyimpan && <Loader2 className="h-4 w-4 animate-spin" />} Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={() => !menyimpan && setForm(null)}>
          <form onSubmit={simpan} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-slate-900">{form.baru ? JENIS[form.jenis || 'nf'].judulForm : JENIS[form.jenis || 'nf'].judulUbah}</h3>
              <button type="button" onClick={() => setForm(null)}><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="space-y-3.5 text-[13px]">
              {form.baru && (
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Kategori</span>
                  <select value={form.jenis || 'nf'} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    onChange={(e) => {
                      const jenisBaru = e.target.value;
                      const ketLama = JENIS[form.jenis || 'nf'].ketBawaan;
                      setForm({ ...form, jenis: jenisBaru, keterangan: (!form.keterangan || form.keterangan === ketLama) ? JENIS[jenisBaru].ketBawaan : form.keterangan });
                      setKategori(jenisBaru);
                    }}>
                    {Object.keys(JENIS).map((kunci) => (
                      <option key={kunci} value={kunci} disabled={kunci === 'sabtu' && data && data.sabtuBelumSiap}>{JENIS[kunci].pilihan} ({JENIS[kunci].simbol})</option>
                    ))}
                  </select>
                </label>
              )}
              {form.baru && (
                <div className="relative">
                  <span className="text-[12px] font-medium text-slate-600">Cari karyawan</span>
                  <div className="mt-1 flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2">
                    <Search className="h-4 w-4 text-slate-400" />
                    <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Nama atau payroll" className="flex-1 outline-none" />
                  </div>
                  {saran.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                      {saran.map((k) => (
                        <button type="button" key={k.id} onClick={() => { setForm({ ...form, payroll: String(k.no_payroll).toUpperCase(), nama: k.nama }); setCari(''); }}
                          className="block w-full px-3 py-2 text-left hover:bg-slate-50">
                          <div className="text-[13px] text-slate-800">{k.nama}</div>
                          <div className="text-[11px] text-slate-500">{k.no_payroll} · {k.divisi || '-'} · {k.lokasi || '-'}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Payroll</span>
                  <input value={form.payroll} disabled={!form.baru} required onChange={(e) => setForm({ ...form, payroll: e.target.value.toUpperCase().trim() })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono disabled:bg-slate-50" />
                </label>
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Nama</span>
                  <input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Mulai (opsional)</span>
                  <input type="date" value={form.mulai || ''} onChange={(e) => setForm({ ...form, mulai: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="text-[12px] font-medium text-slate-600">Selesai (opsional)</span>
                  <input type="date" value={form.selesai || ''} onChange={(e) => setForm({ ...form, selesai: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </label>
              </div>
              <p className="text-[11px] text-slate-400">Kosongkan tanggal = berlaku untuk seluruh data.</p>
              <label className="block">
                <span className="text-[12px] font-medium text-slate-600">Keterangan</span>
                <input value={form.keterangan || ''} onChange={(e) => setForm({ ...form, keterangan: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="flex items-center gap-2 text-[12px] text-slate-600">
                <input type="checkbox" checked={form.aktif !== false} onChange={(e) => setForm({ ...form, aktif: e.target.checked })} /> Aktif
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] text-slate-600">Batal</button>
              <button type="submit" disabled={menyimpan || !form.payroll} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">
                {menyimpan && <Loader2 className="h-4 w-4 animate-spin" />} Simpan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
