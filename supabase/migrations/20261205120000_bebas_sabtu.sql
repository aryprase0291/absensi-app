-- =====================================================================
-- MASTER KARYAWAN BEBAS ABSEN HARI SABTU (5 Des 2026)
--
-- Kategori kedua di halaman "Bebas Absen Mesin & Karyawan Harian".
-- Karyawan di daftar ini tidak wajib absen pada HARI SABTU. Baris mesin
-- hari Sabtu yang TIDAK punya scan sama sekali dan oleh mesin ditandai
-- Alpa (A/AC/kosong) simbolnya diganti O (Off).
--
-- Diterapkan di tabel db_absen itu sendiri (trigger), sama seperti NF,
-- jadi impor data mesin berikutnya ikut terkena.
--
-- Yang TIDAK diubah: Sabtu dengan scan (H, T, So, ...), Cuti, Sakit,
-- Ijin, Dinas Luar, dan hari selain Sabtu. Jam masuk/pulang TIDAK diisi.
--
-- Berbeda dengan NF, mesin sendiri mengeluarkan O. Supaya O buatan
-- master ini bisa dikembalikan ke A saat karyawan dikeluarkan (atau
-- rentang tanggalnya dipersempit), barisnya ditandai kolom
-- db_absen.bebas_sabtu = true.
--
-- Bila karyawan ada di kedua daftar (NF & Sabtu), aturan Sabtu menang
-- untuk hari Sabtu tanpa scan (O, bukan NF).
--
-- PENULIS: Edge Function `master-role` (aksi simpan_sabtu / hapus_sabtu).
-- =====================================================================

create table if not exists karyawan_bebas_sabtu (
  payroll         text primary key,                 -- = db_absen.nik
  nama            text not null default '',
  mulai           date,                             -- null = sejak awal
  selesai         date,                             -- null = seterusnya
  keterangan      text not null default '',
  aktif           boolean not null default true,
  diperbarui_pada timestamptz not null default now(),
  diperbarui_oleh text not null default ''
);
alter table karyawan_bebas_sabtu enable row level security;

-- Penanda O buatan master Sabtu (asal mesinnya Alpa).
alter table db_absen add column if not exists bebas_sabtu boolean not null default false;
create index if not exists db_absen_bebas_sabtu_idx on db_absen (nik) where bebas_sabtu;

-- Apakah (nik, tanggal) termasuk Sabtu bebas absen.
create or replace function bebas_sabtu_berlaku(p_nik text, p_tgl date)
returns boolean language sql stable set search_path = public as $$
  select extract(isodow from p_tgl) = 6 and exists (
    select 1 from karyawan_bebas_sabtu b
     where b.aktif and upper(b.payroll) = upper(trim(coalesce(p_nik, '')))
       and (b.mulai is null or p_tgl >= b.mulai)
       and (b.selesai is null or p_tgl <= b.selesai))
$$;

-- Baris mesin yang boleh diganti O: tanpa scan, ditandai Alpa (atau NF
-- buatan master NF, yang asalnya juga Alpa).
create or replace function _bebas_sabtu_calon(sym text, masuk text, pulang text)
returns boolean language sql immutable as $$
  select coalesce(trim(masuk), '') in ('', '-')
     and coalesce(trim(pulang), '') in ('', '-')
     and upper(coalesce(trim(sym), '')) in ('A', 'AC', '', 'NF')
$$;

-- Satu trigger untuk kedua master: Sabtu dulu, lalu NF.
create or replace function _db_absen_bebas_trg()
returns trigger language plpgsql set search_path = public as $$
declare s text;
begin
  -- O bertanda = Alpa mesin yang diganti master Sabtu; nilai aslinya A.
  if new.bebas_sabtu and upper(trim(new.symbol)) = 'O' then
    new.symbol := 'A';
  end if;
  new.bebas_sabtu := false;

  if _bebas_sabtu_calon(new.symbol, new.masuk, new.pulang)
     and bebas_sabtu_berlaku(new.nik, new.tanggal) then
    new.symbol := 'O';
    new.bebas_sabtu := true;
    return new;
  end if;

  if _bebas_absen_calon(new.symbol, new.masuk, new.pulang, new.jam_kerja) then
    s := bebas_absen_simbol(new.nik, new.tanggal);
    if s is not null then new.symbol := s; end if;
  end if;
  return new;
end; $$;

drop trigger if exists db_absen_bebas on db_absen;
create trigger db_absen_bebas before insert or update of symbol, masuk, pulang, jam_kerja, nik, tanggal, bebas_sabtu
  on db_absen for each row execute function _db_absen_bebas_trg();

-- Terapkan ulang ke data yang sudah ada (p_nik null = semua).
create or replace function terapkan_bebas_sabtu(p_nik text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ke int := 0; v_balik int := 0;
begin
  -- Kembalikan O buatan yang tidak lagi berlaku. Trigger lalu memeriksa
  -- master NF (hari kerja tanpa scan bisa menjadi NF).
  update db_absen d set symbol = 'A', bebas_sabtu = false, diperbarui_pada = now()
   where (p_nik is null or upper(d.nik) = upper(p_nik))
     and d.bebas_sabtu
     and not bebas_sabtu_berlaku(d.nik, d.tanggal);
  get diagnostics v_balik = row_count;

  -- Sabtu Alpa tanpa scan -> O.
  update db_absen d set symbol = 'O', bebas_sabtu = true, diperbarui_pada = now()
   where (p_nik is null or upper(d.nik) = upper(p_nik))
     and not d.bebas_sabtu
     and extract(isodow from d.tanggal) = 6
     and _bebas_sabtu_calon(d.symbol, d.masuk, d.pulang)
     and bebas_sabtu_berlaku(d.nik, d.tanggal);
  get diagnostics v_ke = row_count;

  return jsonb_build_object('diganti', v_ke, 'dikembalikan', v_balik);
end; $$;
