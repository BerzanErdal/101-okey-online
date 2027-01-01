# 101 Okey Masası (Online + Sesli Sohbet)

Arkadaşlarınla gerçek kurallarla oynayabileceğin modern, hızlı, sesli sohbet destekli online **101 Okey** web oyunu.

## Özellikler
- **Gerçek 101 Okey Kuralları** (`shared/rules.ts` — birim testli):
  - 106 taş (4 renk × 1–13 × 2 + 2 sahte okey), 22/21 dağıtım, gösterge & okey belirleme (13 → 1 dönüşümü)
  - Seri perlerde **12-13-1 geçersizdir**
  - Sahte okey joker değildir, yalnızca gerçek okeyin rengini ve sayısını temsil eder
  - Normal açış (101+ puan) ve Çift açış (5+ çift)
  - **Katlamalı** ve **Katlamasız** modlar (Eşli modda sadece rakip takımın açışı barajı yükseltir)
  - **Yandan taş alma** zorunluluğu + **Geri Al (Undo)** desteği
  - **Elden bitme** (katlamalı baraja takılmadan), **Okeyle bitme**, **Çiftle bitme** çarpanları
  - **İşleme** ve masadaki okeyi gerçek taşla **takas etme**
  - **İşlek taş cezası (+101)**, **yere okey atma cezası (+101)**, **atılan taşla açış cezası (×10 / ×20)**
  - 4 oyuncunun çift açması durumunda el iptali, deste bitiminde otomatik puanlama
- **WebRTC Sesli Sohbet**: Canlı konuşma halkası (VAD), mikrofon aç/kapa (`M` kısayolu), kulaklık susturma, kişi başı ses seviyesi ve susturma
- **Akıllı Botlar**: Boş koltuklara eklenebilir; el açar, işleme yapar, okey takas eder ve işlek taş atmaktan kaçınır
- **Yazboz & Sohbet**: El geçmişi, ceza kayıtları, hazır mesajlar ve davet linki (`?room=KOD`)
- **Otomatik Yeniden Bağlanma**: Sayfa yenilense bile aynı koltuğa dönersiniz

## Yerel Geliştirme

```bash
npm install
npm run dev
```

- İstemci: http://localhost:5173
- Sunucu: http://localhost:3001

## Test & Üretim Derlemesi

```bash
npm test
npm run typecheck
npm run build
npm start
```

## Ücretsiz Yayınlama (Render.com)

Bu depo `render.yaml` Blueprint dosyasıyla tek tıkla ücretsiz yayınlamaya hazırdır:

1. Bu klasörü GitHub'da yeni bir repoya push edin.
2. [Render.com](https://render.com) → **New +** → **Blueprint** → GitHub reponuzu seçin.
3. Render otomatik olarak `npm install && npm run build` çalıştırıp `npm start` ile yayına alacaktır.
4. Verilen `https://...onrender.com` linkini arkadaşlarınla paylaş!

Alternatif olarak `Dockerfile` ile Fly.io, Koyeb veya Railway'de çalıştırabilirsiniz.
