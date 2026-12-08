<div align="center">

# © مشارک الاگوش سسٹم ®
### © Musharak Al-Agosh System ®

# **Goffa AI (`Goffa 1.0`) — Uncensored Multimodal AI Studio**

**ونڈوز 11 کمیونیکل (Windows 11 Canonical) اور `© مشارک الاگوش سسٹم ®` پر تیار کردہ — مکمل ان سینسرڈ، تیز رفتار اور بغیر کسی لمٹ کے کام کرنے والا اے آئی سسٹم**

[![Deploy Goffa AI](https://img.shields.io/badge/GitHub%20Actions-Auto%20Deploy-2ea44f?logo=githubactions&logoColor=white)](.github/workflows/deploy.yml)
[![Platform](https://img.shields.io/badge/Environment-Windows%2011%20Canonical-0078D4?logo=windows11&logoColor=white)](#)
[![Experience](https://img.shields.io/badge/Mode-Uncensored%20%7C%20No%20Limits-111827)](#)

</div>

---

## اردو تعارف (Urdu Overview)

**گوفا اے آئی (Goffa 1.0)** ایک جدید **ان سینسرڈ اے آئی (Uncensored AI)** پلیٹ فارم ہے جو **`© مشارک الاگوش سسٹم ®`** سے بنایا گیا ہے اور ہمارا **ونڈوز 11 کمیونیکل (Windows 11 Canonical)** ماحول اس کا بنیادی اسٹوڈیو اور رن ٹائم ہے۔

یہ ایپ آپ کو **بغیر کسی لمٹ (No Limits)** کے مکمل **ان سینسرڈ ایکسپیرینس (Uncensored Experience)** دیتی ہے:
- **کوئی حد نہیں (No Artificial Limits):** مسلسل چیٹ، طویل گفتگو اور خودکار سیشن ریفریشمنٹ کے ساتھ بلاتعطل کام۔
- **تیز رفتار وائس موڈ (Urdu / Hindi / English):** قدرتی آواز، ہنسی مذاق، ایموشنز اور فوری ریئل ٹائم گفتگو۔
- **کرسٹل کلیئر امیج جنریشن (1024×1024):** صاف اور واضح تصاویر کی تخلیق اور ویژول تجزیہ۔
- **لائیو ویب سرچ اور مستقل میموری:** تازہ ترین معلومات کی تلاش اور گفتگو کے دوران صارف کی باتیں یاد رکھنے کی صلاحیت۔
- **5 GB سیلف فریئنگ IDE اور اینڈرائیڈ آٹو ISO سسٹم:** براہِ راست ٹرمینل میں `npm`, `pip`, `gradle`, `adb`, `mkisofs`, آٹو اینڈرائیڈ ISO ڈاؤن لوڈ اور لائیو ڈیو سرورز۔
- **موبائل اور ڈیسک ٹاپ پریویو:** فون اور کمپیوٹر دونوں پر بہترین اسکرین اور مائیکروفون سپورٹ۔

---

## English Overview

**Goffa AI (`Goffa 1.0`)** is an **uncensored AI experience** engineered by **`© مشارک الاگوش سسٹم ®`** (`© Musharak Al-Agosh System ®`) for our **Windows 11 Canonical** ecosystem, built to run with **zero artificial limits**.

### Core Capabilities
- **Uncensored Experience & Zero Artificial Limits:** Multi-lane automatic failover keeps conversations responsive across consecutive turns without stalling or artificial lockouts.
- **Multilingual Live Voice Mode:** Natural Urdu, Hindi, and English voice interaction with expressive personality, parallel speech pre-fetching, and reliable microphone permission handling.
- **Clear Image Creation & Vision:** High-clarity `1024×1024` image generation and uploaded image understanding.
- **Live Web Search & Persistent Memory:** Real-time web verification plus cross-session personal memory retention.
- **5 GB Self-Freeing IDE & Android Side Runtime:** Integrated code explorer, live `npm`/`pip` dev servers, Gradle/ADB tooling, ISO-9660 packaging (`mkisofs`), and automatic Android ISO download & side preview.
- **Mobile-Ready Responsive UI:** Designed cleanly for phones, tablets, and Windows 11 Canonical desktop browsers.

---

## Local Setup (Windows 11 Canonical / Linux / macOS)

### Prerequisites
- **Node.js 22+** (recommended on Windows 11 Canonical or Linux)
- **npm**

### Run Locally
```bash
# 1. Install dependencies
npm install

# 2. Copy optional environment template (works out of the box with no API key required)
cp .env.example .env

# 3. Start development server on http://localhost:3000
npm run dev
```

### Production Build & Start
```bash
npm run lint
npm run build
NODE_ENV=production npm run start
```

---

## Push to GitHub & Deploy with GitHub Actions

This repository includes a complete CI/CD pipeline in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), a production [`Dockerfile`](Dockerfile), and a [`render.yaml`](render.yaml) Blueprint.

### 1. Push Code to Your GitHub Repository
```bash
git init
git add .
git commit -m "Initialize Goffa AI 1.0 — © مشارک الاگوش سسٹم ®"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

### 2. Free Website Deployment on GitHub Pages (`username.github.io`)
Every push to `main` / `master` (or manual run from the **Actions** tab) automatically:
1. Installs dependencies cleanly, checks TypeScript (`npm run lint`), and builds the frontend bundle (`npm run build`).
2. Verifies the app bundle and health checks.
3. Publishes your **100% Free Live Website** automatically to **`https://<your-username>.github.io/<your-repo>/`** using **GitHub Pages** (`actions/deploy-pages@v4`) with zero paid hosting required.
4. *(One-time GitHub repo check, if needed)*: In your GitHub repo go to **Settings → Pages → Source** and make sure **GitHub Actions** is selected.

---

<div align="center">

**© مشارک الاگوش سسٹم ®**  
*Windows 11 Canonical — Goffa AI (Goffa 1.0) Uncensored Edition*

</div>
