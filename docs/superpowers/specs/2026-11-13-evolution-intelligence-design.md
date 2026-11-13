# Faz 1: Evrim & Üretim Zekâsı Tasarım Dokümanı

**Tarih:** 2026-11-13
**Durum:** Taslak — Kullanıcı Onayı Bekliyor
**Sıra:** Faz 1 / 3 (1: Evrim & Üretim Zekâsı → 2: Dış Dünya Beslemesi → 3: Jüri & Doğrulama Sertliği)

---

## 1. Amaç ve Neden

Idea Generator 2 halihazırda kişisel fikir geliştirme ve farklı fikirler keşfetme amacıyla kullanılmaktadır. Mevcut evrim motoru (`public/js/evolve.js`, `server/llm.ts`, `server/engine.ts`) fikirleri puanlayıp dallandırabiliyor ve birleştirebiliyor; ancak üç yapısal tavan taşır:

1. **Bağlam Körlüğü:** `expand` ve `combine` çağrıları ebeveynlerin yalnızca `title + pitch` metnini ve son 40 başlığı görür; jürinin neden düşük/yüksek puan verdiğini (`reason`), alt skorları (O/F/I) ve soy kütüğünü (`lineage`) görmez.
2. **Erken Yakınsama (Homogenization):** `nextMove()` yalnızca toplam `fitness` puanıyla turnuva seçilimi yapar; tematik çeşitlilik veya eksen tamamlayıcılığı gözetmez. Her `expand` sabit aynı promptla çalışır.
3. **Keskinleştirme Eksikliği:** 9–12 puan aralığında (çekirdeği güçlü ama tek bir kusuru olan) fikirleri doğrudan iyileştiren hedefli bir hamle yoktur.

## 2. Hedefler, Kapsam Dışı ve Anti-Hedefler

### Hedefler
- Mevcut çekirdek döngüyü (`seed → expand / combine → judge`) ve mevcut 50 testi bozmadan üretim kalitesini ve çeşitliliğini artırmak.
- `omniroute` / kişisel hesap kotalarını korumak için token kullanımını minimumda tutmak (ekstra çağrı olmadan bağlam zenginleştirme + yalnızca hedefe yönelik `refine` hamlesi).
- Mevcut SQLite veritabanı (`data/ideas.db`) şemasında kırıcı değişiklik (`CHECK` constraint migrasyonu) yapmamak.

### Kapsam Dışı (Sonraki Fazlar)
- Dış veri kaynakları (Hacker News, GitHub, `summary.gaps` otomatik tohumlama) → **Faz 2**.
- İki aşamalı jüri, Red-Team / Şeytanın Avukatı doğrulaması, kullanıcı tercih hafızası → **Faz 3**.

### Anti-Hedefler
- Her adımda 3–5 ayrı LLM çağrısı yapan ağır çoklu ajan konseyine dönüşmek.
- Tuval (`graph.js`) ve sağ panel sadeliğini gereksiz butonlarla boğmak.
- Node 25+ "zero build step" veya "no `innerHTML`" değişmezlerini ihlal etmek.

## 3. Değerlendirilen Yaklaşımlar ve Seçilen Kararlar

- **Yaklaşım:** Mevcut akış üzerine **Katmanlı ve Seçici Evrim** seçildi (sıfır şema değişikliğiyle prompt/seçilim zekâsı + hedefli `refine`).
- **`Refine` Temsili (Karar: Seçenek A):** Veritabanındaki `ideas.kind` kısıtı (`'seed' | 'expand' | 'combine' | 'guest'`) değiştirilmez. `refine` çıktısı `kind: 'expand'` olarak tek ebeveynden türeyen tek çocuk şeklinde saklanır; graf renkleri (`KIND_COLORS`) ve mevcut DB dosyaları korunur.
- **Yaratıcılık Lensleri (Karar: Seçenek 2 — Kontrollü):** Ekstra arka plan job'ı çalıştırılmaz. `expand` tetiklendiğinde (manuel veya otopilot) prompta dönen bir yaratıcılık lensi eklenir; sağ panelde kullanıcı isterse lensi manuel seçebilir (varsayılan `auto`).

## 4. Mimari Bileşenler

### 4.1. Paylaşılan Lens Modülü (`public/js/lenses.js`)
- `score.js` ve `evolve.js` gibi hem sunucu hem tarayıcı tarafından paylaşılan saf ES modülü.
- 5 yaratıcılık lensi tanımlar:
  1. `inversion` — Varsayımı tersine çevirme
  2. `constraint` — Aşırı kısıt (sıfır bütçe / 48 saatte denenebilirlik)
  3. `transfer` — Farklı sektör/alan mekanizması transferi
  4. `audience` — Kullanıcı veya ödeyici rolünü değiştirme
  5. `mechanism` — Yüzeyi atıp çekirdek mekanizmayı başka biçimde kurma
- `pickLens(recentIds)` son kullanılanları atlayarak çeşitliliği korur. `'none'` seçilirse lens eklenmez.

### 4.2. Eleştiri & Soy Kütüğü Farkındalığı (`server/llm.ts`, `server/engine.ts`)
- `expand`, `combine` ve yeni `refine` fonksiyonları ebeveynin O/F/I alt skorlarını, jüri `reason` metnini ve `repo.lineage(id, 3)` çıktısını (en fazla 3 ata) prompta ekler.
- `combine`, iki ebeveynin güçlü ve zayıf eksenlerini açıkça vurgular ve klon/tekrar üretmeme talimatı taşır.
- `expand` ve `combine` geri dönüşü için sıfır-token yerel kelime benzerliği (`jaccardSimilarity`) ile aşırı benzer/klon aday kontrolü yapılır (otopilot veya `combine` sırasında mevcut bir fikre `>= 0.72` benzerlikteyse en fazla 1 kez yeniden üretim veya eleme uygulanır).

### 4.3. Çeşitlilik Korumalı Seçilim & `Refine` (`public/js/evolve.js`)
- `complementarityScore(a, b)`:
  - İki fikrin `keywords` örtüşmesi düşükse bonus, yüksekse ceza verir.
  - Eksen tamamlayıcılığı (birinin düşük ekseninde diğerinin `>= 4` olması) için bonus verir.
  - `keywords` veya alt skorlar mevcut değilse `0` döner (geriye uyumlu).
- `nextMove(ideas, edges, opts)`:
  - İkinci ebeveyn seçilirken turnuva havuzundan `fitness + complementarityScore` dengesi gözetilir.
  - `mutationRate > 0` ve `pool.length >= 3` koşulunda, `9 <= scoreSum <= 12` aralığında, `reason` metni bulunan ve henüz tekli çocuk (`refine`/dallanma) üretilmemiş adaylar varsa `refineRate` (varsayılan `0.25`) olasılığıyla `{ type: 'refine', idea }` döndürür.
  - Mevcut `mutationRate: 0` test kontratı korunur.

### 4.4. Motor, HTTP API ve Arayüz (`server/engine.ts`, `server/app.ts`, `public/js/app.js`, `public/js/i18n.js`)
- `engine.expand(ideaId, { lens? })`: Pano bazlı son kullanılan 3 lensi bellekte izleyerek tekrar etmeyen lens seçer (kullanıcı belirli bir lens seçmediyse).
- `engine.refine(ideaId)`: `llm.refine` çağırır, sonucu `kind: 'expand'` ve `generation: parent.generation + 1` olarak kaydeder, `queueJudge` kuyruğuna atar.
- `engine.autoStep(boardId)`: `nextMove` çıktısında `type === 'refine'` gelirse `doRefine(move.idea.id)` çalıştırıp yargılar ve `{ did: 'refine', ids }` döndürür.
- HTTP API:
  - `POST /api/ideas/:id/expand` gövdesinde opsiyonel `{ lens?: string }` kabul eder.
  - `POST /api/ideas/:id/refine` yeni rota olarak eklenir.
- UI (`public/js/app.js`, `public/js/i18n.js`, `public/style.css`):
  - Sağ panelde `expand` butonunun yanında sade bir lens `<select>` (`auto`, 5 lens, `none`).
  - Sağ panelde puanlanmış fikirlerde `✨ Keskinleştir (Refine)` aksiyon butonu.

## 5. Riskler ve Doğrulama Stratejisi
- **Test Kırılması Riski:** `test/score-evolve.test.ts` ve `test/autopilot.test.ts` içindeki mevcut varsayımlar (`mutationRate: 0` ile kesin `combine`, küçük havuzda `expand`) korunur.
- **Doğrulama:** Her görev TDD adımlarıyla yazılır; sonunda `npm test` (tüm mevcut + yeni unit/entegrasyon testleri) çalıştırılıp çıktı doğrulanır.
