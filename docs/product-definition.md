# RabaRuang — Definisi Produk

**Versi:** 0.1  
**Status:** Draf Kerja — Belum Siap Diimplementasikan

Dokumen ini menjelaskan produk yang ingin dibuat dan batas yang sudah disepakati. Isinya adalah arah pengembangan, bukan laporan kemampuan yang sudah terbukti.

## Ringkasan produk

RabaRuang membantu mahasiswa tunanetra, mahasiswa dengan penglihatan terbatas, serta mahasiswa Tuli dan kurang dengar memahami grafik, diagram, dan rumus dalam pembelajaran.

Pengguna cukup memakai **satu ponsel pribadi**, baik saat mengikuti kuliah maupun belajar sendiri. Tidak diperlukan kamera kedua, alat khusus di kelas, atau teman yang mengoperasikan aplikasi.

Ada dua mode yang saling melengkapi:

- **Raba:** pengguna menjelajahi materi di layar melalui sentuhan dan suara, dengan bantuan getaran.
- **Sorot:** pengguna membaca teks ucapan dosen dan melihat penanda pada bagian materi yang sedang dibahas, jika rujukannya dikenali.

**Setelah persiapan awal, kedua mode harus bekerja tanpa internet, termasuk untuk materi dan ucapan baru.** Kemampuan inti diproses di ponsel, tanpa bergantung pada layanan AI berbayar.

## Masalah yang ingin diselesaikan

Bayangkan dosen menggambar grafik, menunjuk sebuah titik, lalu berkata, “Setelah titik ini, kurvanya mulai turun.”

**Mahasiswa tunanetra membutuhkan cara untuk memeriksa gambarnya.** Mendengar kalimat dosen belum menjelaskan letak titik, bentuk kurva, atau hubungan antarbagian. RabaRuang ingin membantu pengguna mempelajari informasi itu sendiri, bukan hanya menerima deskripsi panjang.

**Mahasiswa Tuli dan kurang dengar membutuhkan hubungan antara ucapan dan gambar.** Teks ucapan membantu, tetapi kata “titik ini” tetap membingungkan jika rujukannya tidak terlihat. Berpindah perhatian antara teks, papan, dan dosen juga dapat membuat informasi terlewat.

Kebutuhan setiap pengguna berbeda. RabaRuang bukan pengganti seluruh bentuk pendampingan atau dukungan belajar lainnya.

## Pengalaman pengguna yang dituju

### Raba — menjelajahi materi dengan sentuhan dan suara

1. Pengguna memulai sesi dan mengarahkan kamera ke materi. Aplikasi membaca materi secara otomatis, tanpa meminta foto berulang kali.
2. Setelah materi dikenali, aplikasi memberikan gambaran singkat tentang isinya.
3. Pengguna menyentuh layar untuk menelusuri gambar. Suara membantu mengenali label dan bentuk; misalnya, perubahan nada menggambarkan pola naik-turun kurva. Getaran menjadi petunjuk tambahan, bukan pengganti gambar timbul.
4. Pengguna juga dapat berpindah antarbagian secara teratur, misalnya dari sumbu ke kurva lalu ke titik berlabel. Ia tidak harus menemukan semuanya dengan menelusuri seluruh layar.
5. Pengguna boleh menurunkan ponsel dan tetap mempelajari materi terakhir. Aplikasi memberitahukan bahwa perubahan papan tidak lagi dipantau.

**Manfaat yang dituju:** pengguna dapat menemukan bagian penting dan memahami bentuk atau hubungan dalam materi dengan lebih mandiri.

Raba harus dapat digunakan bersama pembaca layar Android seperti TalkBack, tanpa mengharuskan pengguna mematikannya. Suara aplikasi dan pembaca layar perlu diatur agar tidak saling bertabrakan. Kebutuhan tampilan bagi pengguna dengan penglihatan terbatas juga perlu diuji.

### Sorot — menghubungkan penjelasan dengan bagian materi

1. Pengguna memulai sesi dengan kamera mengarah ke materi dan mikrofon menangkap penjelasan.
2. Aplikasi menampilkan ucapan dosen dalam bentuk teks Bahasa Indonesia. Teks ini disebut caption atau takarir; isinya mengikuti ucapan, bukan menggantikannya dengan rangkuman.
3. Jika dosen menyebut “titik B” dan aplikasi mengenalinya, bagian tersebut diberi penanda. Teks tetap nyaman dibaca dan tidak menutupi informasi penting atau berpindah-pindah saat dibaca.
4. Jika dosen hanya berkata “bagian ini” dan rujukannya belum diketahui, teks tetap ditampilkan tanpa penanda yang ditebak-tebak.

**Manfaat yang dituju:** pengguna dapat mengikuti penjelasan dan mengetahui bagian materi yang dirujuk ketika penandanya tersedia.

Jika mikrofon masih aktif tetapi kamera tidak melihat papan, caption dapat berlanjut. Aplikasi harus menjelaskan bahwa perubahan papan tidak sedang dipantau.

### Belajar sendiri, bukan hanya di kelas

Pengguna juga dapat mengarahkan kamera ke materi dalam buku atau di layar. Raba membantu menjelajahi materi yang berhasil dibaca. Sorot digunakan ketika ada penjelasan lisan; buku tanpa suara tidak harus memakai kedua mode.

Kemudahan mengarahkan kamera serta kondisi buku, layar, dan papan yang dapat dibaca masih perlu diuji.

## Cakupan prototipe hackathon

Kita menargetkan **kedua mode dan lima kategori materi** berikut:

- **Grafik fungsi:** kurva, sumbu, label, dan titik penting.
- **Diagram alur:** urutan langkah, panah, dan pilihan cabang.
- **Struktur pohon:** simpul, cabang, serta hubungan induk dan anak.
- **Rumus matematika:** simbol dan susunannya, termasuk pangkat atau pecahan.
- **Diagram arsitektur:** komponen dan hubungan antarkomponen dalam sistem.

Setiap kategori perlu memiliki contoh dan batas kesulitan yang jelas. Target ini belum berarti semua tulisan tangan, papan padat, atau gambar bertumpuk dapat dibaca.

Prototipe juga tidak boleh mengarang ketepatan yang tidak tersedia. Sketsa grafik tanpa skala, misalnya, tidak cukup untuk menyatakan koordinat atau rumus yang presisi.

## Aturan utama produk

### Tanpa internet saat belajar

Internet boleh diperlukan sebelum sesi untuk mengunduh aplikasi, berkas pendukung, suara, atau pembaruan. Setelah semuanya siap, pengguna harus dapat:

- Membaca materi baru melalui Raba.
- Membuat caption dari ucapan baru melalui Sorot.
- Menggunakan penanda Sorot ketika rujukannya berhasil dikenali.
- Menjelajahi, mendengar penjelasan, dan membuka materi yang sudah tersedia.

Gambar dan suara diproses di ponsel, bukan dikirim ke layanan AI di luar perangkat. Pengguna tidak perlu menyediakan kunci akses layanan AI sendiri. Pemrosesan AI melalui cloud tidak termasuk cakupan inti prototipe.

Keputusan ini menghindari tagihan AI per pemakaian, bukan berarti seluruh biaya pengembangan dan operasional menjadi nol. Pemrosesan lokal juga memakai baterai dan penyimpanan ponsel.

### Materi tidak berubah mendadak

Kamera dapat memantau pembaruan, tetapi materi yang sedang dijelajahi tidak boleh tiba-tiba bergeser di bawah jari pengguna. Cara memberitahukan dan menerima pembaruan masih perlu ditentukan.

Pengguna harus mengetahui kapan materi sedang dipantau, sedang dibaca, atau sudah siap dipelajari. Gambar kamera yang bergerak belum berarti aplikasi sudah memahami isinya.

### Hasil yang belum lengkap tetap dijelaskan

Bagian yang berguna boleh ditampilkan meskipun hasilnya belum lengkap. Contohnya, pengguna dapat mempelajari kurva walaupun satu label belum terbaca.

Aplikasi menjelaskan bagian yang tidak diketahui dan membantu pengguna mencoba kembali. Hasil lama, rekaman, atau simulasi tidak boleh disajikan seolah merupakan hasil langsung. Peringatan ketidakpastian juga bukan jaminan bahwa semua kesalahan akan terdeteksi.

## Privasi tetap di tangan pengguna

- Pengguna memulai dan menghentikan sesi. Status kamera dan mikrofon harus jelas, dengan kontrol yang mudah digunakan.
- Audio dan video tidak otomatis disimpan secara permanen. Aplikasi tidak menumpuk rekaman untuk diunggah diam-diam.
- Pengguna dapat menyimpan hasil materi. Isi yang ikut tersimpan, termasuk kemungkinan gambar asli, serta cara menghapusnya masih perlu ditentukan.
- Usulan pengiriman data keluar ponsel memerlukan keputusan terpisah, penjelasan data yang dikirim, dan persetujuan pengguna. Ini bukan bagian dari alur inti saat ini.

Penggunaan di kelas tetap mengikuti aturan kampus dan persetujuan pihak terkait. Izin pengguna aplikasi tidak otomatis menjadi izin merekam orang lain.

## Bukti keberhasilan yang dicari

Prototipe harus menunjukkan bahwa pengguna dapat melakukan tugas yang berguna, bukan sekadar melihat fitur berjalan.

- **Raba:** pengguna menemukan elemen dan menjelaskan bentuk atau hubungan penting dalam materi.
- **Sorot:** pengguna mengikuti penjelasan dan mengetahui bagian yang dirujuk ketika penandanya tersedia, tanpa diarahkan ke bagian yang salah.
- **Kemandirian:** alur dapat dilakukan dengan satu ponsel, termasuk saat belajar sendiri.
- **Tanpa internet:** aplikasi membaca materi baru dan membuat caption dari ucapan baru setelah koneksi diputus. Membuka hasil tersimpan saja tidak cukup.
- **Aksesibilitas dan privasi:** pembaca layar, kontrol sesi, serta pemberitahuan keterbatasan dapat digunakan oleh pengguna sasaran.

Demonstrasi memakai materi yang diizinkan dan tidak hanya mengandalkan contoh bawaan. Materi langsung, contoh yang sudah diproses, rekaman, dan simulasi harus dibedakan dengan jelas.

Ponsel acuan adalah **Samsung Galaxy A55, RAM 8 GB, Android 17**, sebagaimana dilaporkan pemiliknya. Ini belum menjadi janji dukungan untuk semua ponsel Android.

Tim perlu mencatat ketepatan hasil, waktu tunggu, kemudahan penggunaan, serta kondisi ponsel selama sesi. Manfaatnya perlu dinilai bersama mahasiswa tunanetra dan Tuli, bukan hanya oleh tim pengembang. Belum ada hasil uji atau target angka yang disepakati; hasil gagal juga harus dilaporkan.

## Keputusan yang masih perlu dibuat

- Contoh materi dan batas kesulitan untuk masing-masing kategori.
- Panduan mengarahkan kamera, cara menerima pembaruan, dan cara mencoba kembali saat pembacaan gagal.
- Kualitas dan waktu tunggu yang cukup berguna bagi pengguna.
- Isi hasil yang disimpan dan cara menghapusnya.
- Pilihan alat pengembangan, pembagian pekerjaan, jadwal, serta rencana pengujian bersama pengguna sasaran.

**Risiko utama:** belum terbukti bahwa semua kemampuan inti dapat berjalan dengan kualitas yang memadai di A55. Jika target terlalu berat, tim membahas ulang tingkat kesulitan materi atau kemampuan demonstrasi. Tim tidak boleh diam-diam menggantinya dengan layanan AI berbayar.

Arah produk sudah ditetapkan. Pengujian diperlukan untuk membuktikan ketercapaiannya, sebelum dokumen ini dirinci menjadi persyaratan yang siap dikerjakan.

### Acuan dokumen

Kesepakatan produk mengacu pada diskusi tim, dossier awal RabaRuang, dan panduan STACK 2026. Dossier serta prototipe di folder `rabaruang/` adalah bahan eksplorasi, bukan bukti seluruh klaimnya sudah terverifikasi. Template abstrak STACK 2026 dipakai sebagai referensi komunikasi, bukan format wajib dokumen ini. Aturan dan jadwal pengumpulan mengikuti pengumuman resmi penyelenggara.

Markdown dan PDF memuat isi yang sama. Perubahan dilakukan pada `docs/product-definition.md`, lalu PDF dihasilkan ulang. Dokumen tetap **versi 0.1** selama penyusunan awal ini; perbaikan bahasa tidak otomatis menaikkan versi.
