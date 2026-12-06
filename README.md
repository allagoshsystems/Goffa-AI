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

### 2. Automatic GitHub Actions Workflow
Every push to `main` / `master` (or manual run from the **Actions** tab) automatically:
1. Installs dependencies, runs TypeScript validation (`npm run lint`), and builds the production bundle (`npm run build`).
2. Starts the production server on port `3000` and verifies `GET /api/health` and `Permissions-Policy: microphone=(self)`.
3. Builds and publishes the ready-to-run Docker container image to **GitHub Container Registry (`ghcr.io/<your-username>/<your-repo>:latest`)** automatically using the built-in `GITHUB_TOKEN`.
4. Deploys automatically to your cloud target if configured in **Settings → Secrets and variables → Actions**:
   - **Render / Railway / Custom Webhook:** Add `DEPLOY_WEBHOOK_URL` secret.
   - **Google Cloud Run:** Add `GCP_SA_KEY` and `GCP_PROJECT_ID` secrets (optional variables: `CLOUD_RUN_SERVICE`, `CLOUD_RUN_REGION`).
   - **One-Click Render Blueprint:** Connect this GitHub repo in Render — `render.yaml` configures Docker build + `/api/health` automatically.

---

<div align="center">

**© مشارک الاگوش سسٹم ®**  
*Windows 11 Canonical — Goffa AI (Goffa 1.0) Uncensored Edition*

</div>
