# Bloodstream of Japan — 24H 3D Transit Visualizer
**日本の交通の血流 — 24時間 3D交通ビジュアライザー**

An open-source 3D web visualization showcasing the 24-hour pulse of Japan's railway and bus networks. Designed for beauty, clarity, and short-form video storytelling (9:16 TikTok / YouTube Shorts).

日本の鉄道・バス網の24時間の鼓動を可視化するオープンソースの3Dビジュアライザーです。

## Features / 特徴
- **Bilingual UI (EN / JP)**: Instant switching between English and Japanese.
- **Collapsible Route Filter**: Toggle individual lines (Shinkansen, JR, Private Rail, Subway, Buses).
- **Zoom-Dynamic Details**:
  - Wide view: Cosmic, glowing bloodstream aesthetic.
  - Zoomed in: 3D translucent buildings, pulsing terminal rings, and station labels appear.
- **SNS-Ready Mode**: Press `H` (or click `Hide`) to keep only the clean title and clock in the upper-center safe zone.

## Folder Structure / 構成
- `index.html` — Layout & MapLibre GL JS setup
- `style.css` — Dark-mode HUD & 9:16 safe clock positioning
- `app.js` — Shared transit engine (animation, zoom effects, filter UI)
- `data/*.json` — Regional transit datasets (Kansai, Tokyo, etc.)

## How to Contribute / 協力してくださる方へ
Contributions are warmly welcome! Whether you want to refine curve coordinates, integrate real GTFS open data, or add new regions (Nagoya, Fukuoka, Sapporo, etc.), please see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License / ライセンス
MIT License — see [`LICENSE`](LICENSE).
