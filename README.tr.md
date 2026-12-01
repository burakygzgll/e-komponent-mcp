<div align="center">

# e-komponent-mcp

**[e-komponent.com](https://www.e-komponent.com/) (Ekom Elektrik Elektronik A.Ş. / Digi-Key Türkiye partneri) elektronik komponent kataloğu için yerel çalışan, açık kaynaklı Model Context Protocol (MCP) sunucusu.**

[English](README.md) · [Türkçe](README.tr.md)

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP](https://img.shields.io/badge/MCP-Stdio-007ACC?style=flat-square)](https://modelcontextprotocol.io/)
[![Lisans: MIT](https://img.shields.io/badge/Lisans-MIT-blue?style=flat-square)](./LICENSE)

</div>

---

<details>
<summary><b>İçindekiler</b></summary>

- [Genel Bakış](#genel-bakış)
- [Neden `e-komponent-mcp`?](#neden-e-komponent-mcp)
- [Sistem Mimarisi](#sistem-mimarisi)
- [Gereksinimler ve Kurulum](#gereksinimler-ve-kurulum)
- [İstemci Yapılandırması](#i̇stemci-yapılandırması)
- [Araçlar (10 Araç)](#araçlar-10-araç)
- [Örnek Kullanım İstemleri](#örnek-kullanım-i̇stemleri)
- [Fiyat, KDV ve Stok Notları](#fiyat-kdv-ve-stok-notları)
- [Ortam Değişkenleri](#ortam-değişkenleri)
- [Depo Yapısı](#depo-yapısı)
- [Geliştirme ve Test](#geliştirme-ve-test)
- [Teşekkür ve İlham](#teşekkür-ve-i̇lham)
- [Sorumluluk Reddi ve Lisans](#sorumluluk-reddi-ve-lisans)
- [İletişim](#i̇letişim)

</details>

## Genel Bakış

`e-komponent-mcp`, yapay zekâ asistanınızın (Antigravity, Claude Desktop, Cursor, Windsurf vb.) doğrudan **e-komponent.com** üzerinden parça aramasını, stok/fiyat kırılımı ve tedarik süresi kontrol etmesini, kategori ve marka bazlı filtreleme yapmasını, BOM maliyeti çıkarmasını ve PDF datasheet okuyarak pinout/limit kontrolü yapmasını sağlar.

## Neden `e-komponent-mcp`?

- **Türkiye'den donanım tasarımı için pratik:** e-komponent.com üzerinde listelenen TL fiyatları gümrük, yurtdışı kargo ve KDV dahil nihai birim fiyatları yansıtır; sunucu hem bu nihai TL fiyatını hem de ham döviz (+KDV) bilgisini ayrı alanlarda verir.
- **Yerel ve yurtdışı stok ayrımı:** Parçanın yerel stokta mı yoksa yurtdışı (Digi-Key vb.) tedarikte mi olduğunu ve tahmini tedarik süresini açıkça raporlar.
- **Tek seferde BOM kontrolü:** KiCad veya şemadan çıkardığınız malzeme listesini topluca sorgulayabilir, [ozdisan-mcp](https://github.com/mert-ozkul/ozdisan-mcp) ile birlikte kullanarak iki tedarikçi arasında anında fiyat/stok karşılaştırması yapabilirsiniz.
- **Doğrudan PDF datasheet okuma:** Ürün sayfasındaki datasheet bağlantısını yerel diske önbellekler (`unpdf` ile) ve pin dizilimi, mutlak maksimum değerler veya tipik uygulama devresi gibi bölümleri doğrudan sohbet içine çeker.
- **Nazik ve hızlı:** Eşzamanlılık sınırı (varsayılan max 3 istek), istekler arası bekleme, `429`/`5xx` otomatik yeniden deneme ve bellek içi TTL önbellek (kategori ağacı 1 saat, ürün/arama 5 dk) ile siteyi yormadan çalışır.

## Sistem Mimarisi

```mermaid
flowchart LR
    AI["Yapay Zekâ İstemcisi (Antigravity / Claude / Cursor)"] <-->|"MCP Stdio (JSON-RPC)"| SRV["e-komponent-mcp Sunucusu (Zod + 10 Araç)"]
    SRV --> HTTP["Hız Sınırlı HTTP İstemcisi (Retry + TTL Önbellek)"]
    HTTP --> WEB["e-komponent.com Katalog ve JSON API"]
    SRV --> PDF["PDF İndirici ve unpdf Metin Çıkarıcı"]
    PDF --> CACHE["Yerel Datasheet Önbelleği"]
```

## Gereksinimler ve Kurulum

- **Node.js 22** veya üzeri (`node --version` ile kontrol edebilirsiniz)

```bash
git clone https://github.com/burakygzgll/e-komponent-mcp.git
cd e-komponent-mcp
npm install
npm run build
```

Derleme sonrasında giriş noktası `dist/index.js` dosyasıdır.

## İstemci Yapılandırması

### Antigravity
`~/.gemini/config/mcp_config.json` (Windows'ta `C:\Users\<Kullanici>\.gemini\config\mcp_config.json`) dosyasındaki `mcpServers` bloğuna ekleyin:

```json
{
  "mcpServers": {
    "e-komponent": {
      "command": "node",
      "args": ["C:\\tam\\yol\\e-komponent-mcp\\dist\\index.js"]
    }
  }
}
```

### Claude Desktop
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`

Aynı `mcpServers` bloğunu ekleyip Claude Desktop'ı tamamen kapatıp yeniden açın.

### Cursor
Global kullanım için `~/.cursor/mcp.json`, proje bazlı kullanım için `.cursor/mcp.json` dosyasına aynı bloğu ekleyin.

*(Paket npm'e yayınlandığında `command: "npx"`, `args: ["-y", "e-komponent-mcp"]` şeklinde tek satırda da kullanılabilir.)*

## Araçlar (10 Araç)

| Araç | Ne Yapar? | Başlıca Parametreler |
| :--- | :--- | :--- |
| **`search_products`** | Parça kodu (MPN) veya anahtar kelimeyle arama yapar; kategori dağılımını da döndürür. | `query`, `category?`, `in_stock?`, `sort?`, `page?`, `page_size?` |
| **`get_product`** | Tek bir ürünün tam detayını getirir (MPN, SKU, tedarikçi kodu, TL + döviz fiyat, kırılımlar, stok kaynağı, tedarik süresi, MOQ, teknik özellikler, datasheet URL). | `product` (MPN, slug veya tam URL) |
| **`browse_categories`** | Ana kategorileri veya seçilen kategorinin alt kategorilerini listeler. | `parent?` |
| **`search_categories`** | Anahtar kelimeyle kategori ağacında arama yapar. | `query`, `limit?` |
| **`get_category_filters`** | Kategorideki alt kategorileri, markaları (ID + ürün sayısı), tedarikçileri, özellikleri ve min/max fiyat aralığını döndürür. | `category` |
| **`filter_products`** | Kategori içinde marka, stok, fiyat aralığı ve sıralama ile ürünleri listeler. | `category`, `brand?`, `query?`, `in_stock?`, `min_price?`, `max_price?`, `sort?`, `page?`, `page_size?` |
| **`compare_products`** | 2–5 ürünü fiyat, stok, tedarik süresi, kılıf/paketleme ve teknik özelliklerle yan yana karşılaştırır. | `products` (2–5 elemanlı dizi) |
| **`check_bom`** | Malzeme listesini topluca sorgular; stok yeterliliği, MOQ, satır ve toplam maliyeti (KDV dahil TL) hesaplar. | `items?` (`[{ part, quantity, reference? }]`) veya `bom_text?` |
| **`download_datasheet`** | Ürünün datasheet PDF'ini yerel diske indirir; zaten indirilmişse önbellekten döner. | `product?`, `url?`, `directory?`, `overwrite?` |
| **`read_datasheet`** | İndirilen PDF içinden anahtar kelime araması (`search`) veya sayfa aralığı (`pages`) ile metin çıkarır. | `product?`, `url?`, `search?`, `pages?`, `max_chars?` |

## Örnek Kullanım İstemleri

- **Parça arama ve detay:**
  > *"e-komponent'te `STM32F103` araması yap, stokta olan LQFP kılıflı modelleri fiyat sırasıyla listele."*
- **Datasheet okuma:**
  > *"`STM32F103VBT7` için datasheet'i indir ve `absolute maximum ratings` ile `pinout` sayfalarını özetle."*
- **Karşılaştırma:**
  > *"`STM32F103VBT7` ile `STM32F103RCT6` ürünlerini e-komponent üzerinden fiyat, stok ve teknik özellikleriyle karşılaştır."*
- **Toplu BOM kontrolü:**
  > *"Şu BOM listesini e-komponent'te kontrol et: `STM32F103VBT7:2, AMS1117-3.3:10, NE555DR:5`. Toplam maliyet ve tedarik sürelerini tablo yap."*
- **Tedarikçi karşılaştırması (`ozdisan-mcp` ile birlikte):**
  > *"Bu kartın BOM'unu hem Özdisan hem e-komponent üzerinde sorgula; hangi parçayı nereden almak daha avantajlı göster."*

## Fiyat, KDV ve Stok Notları

- **`price.priceTry`:** Sitede gösterilen, KDV + gümrük + yurtdışı kargo dahil birim TL fiyatıdır (`vatIncludedInTry: true`).
- **`price.rawPrice` / `rawCurrency`:** Ürünün ham döviz bazlı KDV hariç referans fiyatıdır (ör. `13.36 USD`).
- **`stock.stockOrigin`:** `local` (yerel stok), `international` (yurtdışı / Digi-Key vb. stok), `out_of_stock` veya `unknown` değerlerinden birini alır.
- **`stock.leadTime`:** Sitede belirtilen tahmini tedarik süresidir (ör. `7 - 10 İş Günü`).

## Ortam Değişkenleri

Tüm ayarlar opsiyoneldir:

| Değişken | Varsayılan | Açıklama |
| :--- | :--- | :--- |
| `EKOMPONENT_MAX_CONCURRENCY` | `3` | Aynı anda yürütülecek maksimum HTTP isteği |
| `EKOMPONENT_MIN_DELAY_MS` | `150` | İstekler arası minimum bekleme süresi (ms) |
| `EKOMPONENT_TIMEOUT_MS` | `20000` | Tekil HTTP isteği zaman aşımı (ms) |
| `EKOMPONENT_MAX_RETRIES` | `2` | `429` / `5xx` / ağ hatalarında yeniden deneme sayısı |
| `EKOMPONENT_DOWNLOAD_DIR` | `~/Downloads/ekomponent-datasheets` | İndirilen datasheet PDF'lerinin kaydedileceği klasör |

## Depo Yapısı

```text
e-komponent-mcp/
├── README.md                    # İngilizce dokümantasyon
├── README.tr.md                 # Türkçe dokümantasyon
├── LICENSE                      # MIT Lisansı
├── src/
│   ├── index.ts                 # MCP Stdio sunucu giriş noktası
│   ├── config.ts                # Zaman aşımı, cache TTL ve varsayılan ayarlar
│   ├── types/index.ts           # TypeScript veri modelleri
│   ├── client/
│   │   ├── http.ts              # Eşzamanlılık sınırlı, retry + TTL önbellekli HTTP istemcisi
│   │   └── ekomponent.ts        # Katalog, filtre, BOM ve datasheet iş akışları
│   ├── parsers/
│   │   ├── search.ts            # Ürün listeleme ve Türkçe sayı/fiyat ayrıştırıcı
│   │   ├── product.ts           # JSON-LD + teknik özellikler + stok/fiyat + datasheet ayrıştırıcı
│   │   ├── category.ts          # T-Soft kategori ağacı ve filtre JSON ayrıştırıcı
│   │   └── datasheet.ts         # PDF indirme, güvenli yol kontrolü ve unpdf metin çıkarımı
│   └── tools/register.ts        # 10 MCP aracının Zod şemaları ve kayıtları
└── tests/
    ├── fixtures/                # Offline unit testler için örnek HTML/JSON çıktıları
    ├── unit/parsers.test.ts     # Ayrıştırıcı, cache ve rate-limiter testleri
    └── e2e/mcp.e2e.test.ts      # Canlı Stdio MCP el sıkışma, arama ve BOM testi
```

## Geliştirme ve Test

```bash
npm run dev         # tsx ile geliştirme modunda çalıştır
npm run typecheck   # TypeScript strict tip kontrolü
npm run build       # dist/ çıktısını derle
npm test            # Offline fixture tabanlı unit testler (Vitest)
npm run test:e2e    # Derleme + canlı e-komponent.com MCP stdio testi
npm run test:all    # Tüm test paketi
```

## Teşekkür ve İlham

Bu projenin araç tasarımı ve geliştirme motivasyonu için [Mert Özkul](https://github.com/mert-ozkul) tarafından MIT lisansıyla açık kaynak olarak geliştirilen **[ozdisan-mcp](https://github.com/mert-ozkul/ozdisan-mcp)** projesine teşekkürler. İki sunucuyu birlikte kullanarak Türkiye'deki donanım projelerinizde Özdisan ve E-Komponent arasında yan yana stok/fiyat karşılaştırması yapabilirsiniz.

## Sorumluluk Reddi ve Lisans

Bu proje **Ekom Elektrik Elektronik A.Ş. (e-komponent.com)** veya **Digi-Key Electronics** ile resmi bir bağı olmayan, topluluk tarafından geliştirilmiş salt-okunur bir entegrasyon aracıdır. Fiyat ve stok bilgileri anlık değişebilir; sipariş öncesinde site üzerinden teyit edilmelidir.

**[MIT Lisansı](./LICENSE)** ile lisanslanmıştır.

## İletişim

**Burak Yağız Güllü** — [LinkedIn](https://www.linkedin.com/in/gulluburakyagiz/) · [GitHub](https://github.com/burakygzgll) · `gulluburakyagiz@gmail.com`
