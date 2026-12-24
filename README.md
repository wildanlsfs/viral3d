# Viral3D

Buat video pendek 3D vertikal (TikTok, Reels, Shorts) cukup dengan mengobrol bersama agen AI.

Agen merekomendasikan konsep, kamu memilih, lalu agen menulis naskah, memeriksa gambarnya, dan merender MP4 1080x1920 lengkap dengan narasi, caption per kata, dan efek suara.

![Contoh hasil: hujan sofa, kota bohong, dan jadi remote TV](docs/preview.jpg)

- **Dikendalikan lewat MCP**, jadi bisa disambungkan ke agen AI yang mendukung MCP. Bisa juga dipakai langsung dari terminal.
- **Konsep bisa dipilih atau direkomendasikan**: 9 format (misalnya "Di Kota Ini", "Kalau Aku Jadi...", "Bagaimana Kalau") dan 15 niche.
- **Gambar dari kode three.js**, bukan generator video AI.
- **Tiga gaya gambar**: 3D mainan, 3D anime, dan anime 2D yang dilukis lewat kode.
- **Faceless dan tanpa musik** secara bawaan. Suaranya hanya narasi dan efek suara.

## Mulai cepat

### 1. Siapkan kebutuhan

| Kebutuhan | Guna |
|---|---|
| [Rust](https://rustup.rs) versi terbaru | membangun program |
| [ffmpeg](https://ffmpeg.org) | menyusun video dan audio |
| Google Chrome, Chromium, Edge, atau Brave | merender three.js |
| [uv](https://docs.astral.sh/uv/) dan internet | suara narasi (Edge TTS) |

Di macOS: `brew install rust ffmpeg uv`

> Baru diuji di macOS. Kode untuk Linux sudah disiapkan, tetapi belum diuji.

### 2. Pasang

```bash
git clone https://github.com/wildanlsfs/viral3d.git
cd viral3d
make install            # hasil: bin/viral3d; folder target/ langsung dibersihkan
./bin/viral3d doctor    # cek kelengkapan
```

### 3. Coba render satu contoh

```bash
./bin/viral3d render examples/hujan-sofa.json
```

Lokasi videonya ditampilkan setelah selesai. Bawaannya `~/Movies/Viral3D/videos` di macOS dan `~/Videos/Viral3D/videos` di sistem lain.

## Sambungkan ke agen AI

Tambahkan ini ke konfigurasi MCP agenmu. Ganti path-nya dengan path lengkap di komputermu:

```json
{
  "mcpServers": {
    "viral3d": { "command": "/path/lengkap/ke/viral3d/bin/viral3d" }
  }
}
```

Format ini dipakai banyak klien, termasuk Cursor dan Gemini CLI. Kalau klienmu memakai format lain, isi perintahnya dengan path yang sama, tanpa argumen.

Untuk klien yang memakai HTTP, jalankan `./bin/viral3d http 8765`, lalu arahkan ke `http://127.0.0.1:8765/mcp`. Alamat ini hanya bisa diakses dari komputer yang sama.

Setelah tersambung, cukup bilang:

> Buatkan video viral niche keuangan, kasih aku 3 pilihan konsep.

> Ganti lokasinya jadi pasar, lalu buat versi 30 detik.

## Alat MCP

| Alat | Guna |
|---|---|
| `list_options` | semua format, niche, tujuan, lokasi, aksi, kamera, efek, dan benda |
| `recommend_concepts` | rekomendasi menurut niche, tujuan, dan riwayat videomu |
| `get_format_guide` | struktur, aturan naskah, dan contoh lengkap |
| `create_story`, `edit_story`, `get_story` | menulis dan mengubah naskah, dengan validasi dan skor kesiapan |
| `preview_story` | gambar tiap adegan untuk diperiksa sebelum render |
| `render_video`, `render_status` | render MP4 dan pemeriksaan mutu |
| `list_library`, `clean_storage` | daftar hasil dan pembersihan disk |

## Perintah terminal

```bash
./bin/viral3d recommend keuangan views              # rekomendasi konsep
./bin/viral3d options visual                        # pilihan visual
./bin/viral3d schema                                # skema JSON naskah
./bin/viral3d check cerita.json                     # validasi dan skor
./bin/viral3d preview cerita.json hasil.jpg         # gambar tiap adegan
./bin/viral3d render cerita.json --draft            # render cepat
./bin/viral3d render cerita.json                    # render final
```

Lihat folder [`examples/`](examples) untuk contoh naskah lengkap.

## Anime 2D

![Contoh anime 2D](docs/anime-2d.jpg)

Adegan 2D dilukis dengan Canvas, tanpa generator gambar AI. Isi `"art"` pada tiap beat dan pakai `"caption_style": "sinema"`. Hasilnya 60 fps. Saat ini tersedia 13 adegan (lihat `viral3d options visual`); adegan baru ditambahkan di `web/gambar.js` dan `web/catalog.json`. Contoh lengkap: [`examples/burung-kertas.json`](examples/burung-kertas.json).

## Potongan tubuh retro

Adegan bergaya gim retro yang memperlihatkan luka dari dalam: paku menembus kulit, darah membeku, sel imun bekerja, sampai kulit menutup. Semuanya digambar lewat kode dan akhirnya menyambung lagi ke awal. Contoh utuh: [`examples/paku-berkarat.json`](examples/paku-berkarat.json) (dengan narasi) dan [`examples/panah-paha.json`](examples/panah-paha.json) (tanpa narasi, hanya label dan efek suara).

```bash
./bin/viral3d render examples/paku-berkarat.json
```

![Contoh potongan tubuh retro](docs/retro.jpg)

## Gaya 3D anime

![Contoh gaya anime](docs/anime.jpg)

Bilang ke agen *"pakai gaya anime"*, isi `"look": "anime"` di naskah, atau tambahkan `--anime` di terminal. Gaya ini memakai cel-shading, garis tinta, tokoh berproporsi anime, dan simbol emosi komik. Tersedia juga efek `aura`, `petals`, dan `impact`, aksi `power`, serta lokasi `rooftop`. Contoh lengkap: [`examples/garam-anime.json`](examples/garam-anime.json).

## Tokoh faceless

Tokoh dibuat tanpa mata dan hidung; ekspresinya terlihat lewat mulut, alis, dan gerak tubuh. Untuk video tanpa tokoh sama sekali (hanya benda dan narasi), isi `"characters": "none"` di naskah, atau minta langsung ke agen.

## Menambah konsep sendiri

- **Format atau niche:** `data/concepts.json`
- **Benda 3D:** `web/props.json`

Jalankan `make install` setelah mengubahnya. Tanpa mengubah kode pun, agen bisa memakai format `custom` dan merakit benda baru lewat `custom_props`.

## Pengaturan

| Variabel | Guna |
|---|---|
| `VIRAL3D_HOME` | folder penyimpanan naskah, cache, dan video |
| `VIRAL3D_CHROME` | path browser bila tidak ditemukan otomatis |
| `VIRAL3D_WORKERS` | jumlah proses render paralel |

## Yang perlu diketahui

- Skor menilai kelengkapan resep (hook, tempo, struktur), **bukan** ramalan jumlah penonton.
- Teks narasi dikirim ke layanan suara Microsoft Edge. Gambar, efek suara, dan video diproses di komputermu.
- Data tren di katalog terakhir dicek 22 Desember 2026.

## Lisensi

Kode Viral3D berlisensi [MIT](LICENSE): bebas dipakai, diubah, dan dibagikan.

Komponen pihak ketiga memakai lisensinya sendiri:

- [three.js](https://threejs.org): lisensi MIT ([teks](web/vendor/THREE-LICENSE))
- [Montserrat](https://github.com/JulietaUla/Montserrat): SIL Open Font License 1.1 ([teks](web/vendor/MONTSERRAT-OFL.txt))
