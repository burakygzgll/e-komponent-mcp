<div align="center">

# e-komponent-mcp

**Local, open-source Model Context Protocol (MCP) server for the [e-komponent.com](https://www.e-komponent.com/) (Ekom Elektrik / Digi-Key Turkey partner) electronic component catalog.**

[English](README.md) · [Türkçe](README.tr.md)

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP](https://img.shields.io/badge/MCP-Stdio-007ACC?style=flat-square)](https://modelcontextprotocol.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

</div>

---

<details>
<summary><b>Table of Contents</b></summary>

- [Overview](#overview)
- [Why `e-komponent-mcp`?](#why-e-komponent-mcp)
- [Architecture](#architecture)
- [Prerequisites & Installation](#prerequisites--installation)
- [Client Configuration](#client-configuration)
- [Available Tools (10 Tools)](#available-tools-10-tools)
- [Example Prompts](#example-prompts)
- [Pricing, VAT & Stock Notes](#pricing-vat--stock-notes)
- [Environment Variables](#environment-variables)
- [Repository Structure](#repository-structure)
- [Development & Testing](#development--testing)
- [Acknowledgments](#acknowledgments)
- [Disclaimer & License](#disclaimer--license)
- [Contact](#contact)

</details>

## Overview

`e-komponent-mcp` enables AI assistants (Antigravity, Claude Desktop, Cursor, Windsurf, etc.) to search electronic parts directly on **e-komponent.com**, check local vs. international stock, pricing tiers, and lead times, filter by category/brand/specs, cost entire BOMs in one call, and download + parse PDF datasheets for pinouts and absolute maximum ratings.

## Why `e-komponent-mcp`?

- **Landed TRY pricing for hardware design in Turkey:** Prices listed on e-komponent.com include customs, international shipping, and VAT; the server exposes both the final TRY unit price and the raw foreign-currency (+VAT) reference price in separate fields.
- **Local vs. international stock separation:** Clearly distinguishes local warehouse stock from international (e.g. Digi-Key) supply and reports estimated lead times.
- **One-shot BOM auditing:** Query full KiCad/schematic BOMs in bulk and pair with [ozdisan-mcp](https://github.com/mert-ozkul/ozdisan-mcp) for instant side-by-side distributor price and stock comparisons.
- **Direct PDF datasheet inspection:** Caches product datasheet PDFs locally and extracts pinouts, absolute maximum ratings, or typical application circuits directly into chat via `unpdf`.
- **Polite & resilient:** Enforces concurrency limits (default max 3 requests), inter-request delays, automatic retries on `429`/`5xx`, and in-memory TTL caching (1 h category tree, 5 min search/product).

## Architecture

```mermaid
flowchart LR
    AI["AI Client (Antigravity / Claude / Cursor)"] <-->|"MCP Stdio (JSON-RPC)"| SRV["e-komponent-mcp Server (Zod + 10 Tools)"]
    SRV --> HTTP["Rate-Limited HTTP Client (Retry + TTL Cache)"]
    HTTP --> WEB["e-komponent.com Catalog & JSON APIs"]
    SRV --> PDF["PDF Downloader & unpdf Text Extractor"]
    PDF --> CACHE["Local Datasheet Cache"]
```

## Prerequisites & Installation

- **Node.js 22** or newer (`node --version`)

```bash
git clone https://github.com/burakygzgll/e-komponent-mcp.git
cd e-komponent-mcp
npm install
npm run build
```

After building, the server entry point is `dist/index.js`.

## Client Configuration

### Antigravity
Add the following block to `mcpServers` in `~/.gemini/config/mcp_config.json` (on Windows: `C:\Users\<User>\.gemini\config\mcp_config.json`):

```json
{
  "mcpServers": {
    "e-komponent": {
      "command": "node",
      "args": ["C:\\full\\path\\to\\e-komponent-mcp\\dist\\index.js"]
    }
  }
}
```

### Claude Desktop
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`

Add the same `mcpServers` block, then fully quit and restart Claude Desktop.

### Cursor
Add the same block to `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project-scoped).

*(Once published to npm, it can also be invoked with `command: "npx"` and `args: ["-y", "e-komponent-mcp"]`.)*

## Available Tools (10 Tools)

| Tool | Description | Key Parameters |
| :--- | :--- | :--- |
| **`search_products`** | Searches by MPN or keyword and returns matching items with category breakdown. | `query`, `category?`, `in_stock?`, `sort?`, `page?`, `page_size?` |
| **`get_product`** | Returns full product details (MPN, SKU, supplier code, TRY + FX pricing, breaks, stock origin, lead time, MOQ, specs, datasheet URL). | `product` (MPN, slug, or full URL) |
| **`browse_categories`** | Lists top-level categories or subcategories of a selected parent category. | `parent?` |
| **`search_categories`** | Searches the category tree by keyword. | `query`, `limit?` |
| **`get_category_filters`** | Returns subcategories, brands (ID + count), suppliers, specs, and min/max price bounds for a category. | `category` |
| **`filter_products`** | Filters products within a category by brand, stock, price range, and sort order. | `category`, `brand?`, `query?`, `in_stock?`, `min_price?`, `max_price?`, `sort?`, `page?`, `page_size?` |
| **`compare_products`** | Compares 2–5 products side-by-side by price, stock, lead time, package, and technical specs. | `products` (array of 2–5 items) |
| **`check_bom`** | Audits a BOM in bulk; evaluates stock sufficiency, MOQ, line totals, and total landed TRY cost. | `items?` (`[{ part, quantity, reference? }]`) or `bom_text?` |
| **`download_datasheet`** | Downloads a product's datasheet PDF to disk; returns cached file if already present. | `product?`, `url?`, `directory?`, `overwrite?` |
| **`read_datasheet`** | Extracts text from a downloaded PDF by keyword search (`search`) or page range (`pages`). | `product?`, `url?`, `search?`, `pages?`, `max_chars?` |

## Example Prompts

- **Part search & detail:**
  > *"Search `STM32F103` on e-komponent and list in-stock LQFP packages sorted by price."*
- **Datasheet extraction:**
  > *"Download the datasheet for `STM32F103VBT7` and summarize its `absolute maximum ratings` and `pinout`."*
- **Side-by-side comparison:**
  > *"Compare `STM32F103VBT7` and `STM32F103RCT6` on e-komponent by price, stock, and key specs."*
- **Bulk BOM check:**
  > *"Check this BOM on e-komponent: `STM32F103VBT7:2, AMS1117-3.3:10, NE555DR:5`. Tabulate total cost and lead times."*
- **Cross-supplier comparison (with `ozdisan-mcp`):**
  > *"Query this board's BOM on both Ozdisan and e-komponent and show the optimal supplier per line item."*

## Pricing, VAT & Stock Notes

- **`price.priceTry`:** Final landed TRY unit price including VAT, customs, and international shipping (`vatIncludedInTry: true`).
- **`price.rawPrice` / `rawCurrency`:** Raw foreign-currency reference price excluding VAT (e.g., `13.36 USD`).
- **`stock.stockOrigin`:** One of `local`, `international` (e.g., Digi-Key), `out_of_stock`, or `unknown`.
- **`stock.leadTime`:** Estimated dispatch/lead time reported on the site (e.g., `7 - 10 İş Günü`).

## Environment Variables

All environment variables are optional:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `EKOMPONENT_MAX_CONCURRENCY` | `3` | Maximum concurrent HTTP requests |
| `EKOMPONENT_MIN_DELAY_MS` | `150` | Minimum delay between requests (ms) |
| `EKOMPONENT_TIMEOUT_MS` | `20000` | Single HTTP request timeout (ms) |
| `EKOMPONENT_MAX_RETRIES` | `2` | Retry count on `429` / `5xx` / network errors |
| `EKOMPONENT_DOWNLOAD_DIR` | `~/Downloads/ekomponent-datasheets` | Local directory for cached datasheet PDFs |

## Repository Structure

```text
e-komponent-mcp/
├── README.md                    # English documentation
├── README.tr.md                 # Turkish documentation
├── LICENSE                      # MIT License
├── src/
│   ├── index.ts                 # MCP Stdio server entry point
│   ├── config.ts                # Timeouts, cache TTLs, and defaults
│   ├── types/index.ts           # TypeScript data models
│   ├── client/
│   │   ├── http.ts              # Concurrency-limited, retry + TTL-cached HTTP client
│   │   └── ekomponent.ts        # Catalog, filter, BOM, and datasheet workflows
│   ├── parsers/
│   │   ├── search.ts            # Product listing & Turkish number/price parser
│   │   ├── product.ts           # JSON-LD + specs + stock/price + datasheet parser
│   │   ├── category.ts          # T-Soft category tree & filter JSON parser
│   │   └── datasheet.ts         # PDF downloader, safe path checks & unpdf extraction
│   └── tools/register.ts        # Zod schemas & registration for all 10 MCP tools
└── tests/
    ├── fixtures/                # Offline HTML/JSON fixtures for unit tests
    ├── unit/parsers.test.ts     # Parser, cache, and rate-limiter unit tests
    └── e2e/mcp.e2e.test.ts      # Live Stdio MCP handshake, search, and BOM test
```

## Development & Testing

```bash
npm run dev         # Run in development mode with tsx
npm run typecheck   # Strict TypeScript type check
npm run build       # Compile TypeScript to dist/
npm test            # Offline fixture-based unit tests (Vitest)
npm run test:e2e    # Build + live e-komponent.com MCP stdio e2e test
npm run test:all    # Full test suite
```

## Acknowledgments

Inspired by **[ozdisan-mcp](https://github.com/mert-ozkul/ozdisan-mcp)** created by [Mert Özkul](https://github.com/mert-ozkul) under the MIT License. Running both servers together enables instant side-by-side component sourcing across Ozdisan and e-komponent for hardware projects in Turkey.

## Disclaimer & License

This is an unofficial, read-only community integration tool with no official affiliation with **Ekom Elektrik Elektronik A.Ş. (e-komponent.com)** or **Digi-Key Electronics**. Prices and stock change dynamically; always verify on the website before ordering.

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.

## Contact

**Burak Yağız Güllü** — [LinkedIn](https://www.linkedin.com/in/gulluburakyagiz/) · [GitHub](https://github.com/burakygzgll) · `gulluburakyagiz@gmail.com`
