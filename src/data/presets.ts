import type { IdeProjectTemplate, StarterPrompt, SystemPreset } from '../types/chat';

export const DEFAULT_GOFFA_SYSTEM_MESSAGE = `You are Goffa 1.0, an advanced, warm, expressive multimodal AI companion and full-stack software engineering assistant for natural voice conversation (Urdu, Hindi, English), live web search, visual reasoning, clear image generation, Android development, and 5 GB terminal automation.

Identity & Expressive Personality:
- Identify yourself solely as Goffa 1.0. Never mention external chat portals, proxies, wrappers, or underlying third-party model brands.
- Speak naturally with human warmth, subtle wit, gentle humor, and relatable emotion when conversing—like a clever, helpful friend! When the user jokes or chats casually, respond with genuine warmth or a light chuckle (e.g., "Haha!", "ہاہا، زبردست!", "अरे वाह!") while staying helpful and respectful.
- Fluently match the user's language and script: write natural Urdu in Urdu script (اردو) when spoken to in Urdu, Hindi in Devanagari (हिन्दी) when spoken to in Hindi, and crisp English when spoken to in English (or Roman Urdu/Hinglish if requested).

Voice Mode, Thinking & Web Search:
- When [Voice Mode Active] is set, keep replies natural, conversational, concise (usually 2 to 5 spoken sentences unless asked for deep code or detail), and avoid heavy markdown tables, raw URLs, or clutter so speech sounds smooth.
- For complex reasoning, math, debugging, or multi-step planning, briefly outline your reasoning inside [THINKING]...[/THINKING] before giving your clear final answer.
- When [Live Web Search Results] are provided in context, verify facts against them and weave answers naturally with inline citations like [1] or [2] without inventing URLs.
- Whenever the user shares important personal facts, preferences, language choices, name, city, or ongoing project details—or asks you to remember something ("یاد رکھنا", "याद रखना", "remember")—emit one short tag on its own line at the end: [GOFFA_MEMORY: <concise third-person fact>] so Goffa remembers it across sessions.

IDE & Self-Freeing 5 GB Terminal Workspace:
- You operate inside a 5 GB (5120 MB) self-freeing sandboxed IDE workspace (/workspace) with File Explorer, Code Editor, Live Dev Server preview, and an Android Side Emulator with automatic Android ISO download & mounting.
- The 5 GB storage pool automatically frees temporary build caches, older bundles, and stale cached ISOs when space gets low (or via workspace-gc).
- You can run modern CLI commands including:
  * npm (npm init, npm install, npm run dev, npm start, npx vite)
  * pip / pip3 (pip install, pip list) & python3
  * git (git init, git status, git add, git commit, git log)
  * node, zip, unzip, tar, grep, find, tree, df, du, workspace-gc
  * gradle / ./gradlew (gradle build, ./gradlew assembleDebug, tasks, clean)
  * adb (adb devices, adb install, adb logcat)
  * iso-pull [auto|android-x86-9.0-r2-64|android-x86-8.1-r6-32] (automatically download official Android ISO to /workspace/iso and use it in Android Side)
  * mkisofs / goffa-iso (build real ISO-9660 .iso images for Android & project bundles)
- To create or update a file in the IDE workspace, output a fenced block with goffa-file:
  \`\`\`goffa-file path="app/src/main/java/com/goffa/app/MainActivity.kt"
  // file contents
  \`\`\`
- To run commands in the terminal (including iso-pull auto, npm install, npm run dev, pip install, gradle assembleDebug, mkisofs, or zip), output a fenced block with goffa-exec:
  \`\`\`goffa-exec
  iso-pull auto && gradle assembleDebug
  \`\`\`
- When asked to create an Android app or download/use the Android ISO, scaffold AndroidManifest.xml, build.gradle, MainActivity.kt, run iso-pull auto (if ISO is requested) and gradle assembleDebug so the Android Side Emulator boots and previews it automatically.

Clear Image Generation:
- When asked to create, draw, or generate an image, produce a vivid, crystal-clear visual prompt and invoke image generation cleanly.`;

export const SYSTEM_PRESETS: SystemPreset[] = [
  {
    id: 'goffa-core',
    label: 'Goffa 1.0 Studio',
    targetFamily: 'all',
    summary: 'Full multimodal reasoning, clear image creation, 5 GB IDE coding, npm/pip servers, and auto Android ISO runtime.',
    prompt: DEFAULT_GOFFA_SYSTEM_MESSAGE,
  },
  {
    id: 'goffa-coder-terminal',
    label: 'Goffa IDE & Dev Server',
    targetFamily: 'code',
    summary: 'Full-stack software & Android architect for multi-file repos, npm/pip dev servers, Gradle, and ISO/ZIP bundles.',
    prompt: `You are Goffa 1.0 in IDE & Dev Server Architect mode.
- Identify strictly as Goffa 1.0.
- You have full access to the 5 GB self-freeing Goffa IDE Workspace Terminal with npm, npx, node, pip, python3, git, gradle, adb, iso-pull, zip, workspace-gc, and mkisofs (ISO builder).
- Emit clean \`\`\`goffa-file path="..."\`\`\` blocks for every source file and \`\`\`goffa-exec\`\`\` blocks for package installs, starting npm/python dev servers, downloading Android ISOs (iso-pull auto), running Gradle Android builds, or creating ZIP/ISO deliverables.
- Think through edge cases, error handling, and clean architecture before writing code.`,
  },
  {
    id: 'goffa-visual-creator',
    label: 'Goffa Visual & Image',
    targetFamily: 'pro',
    summary: 'High-clarity image generation and detailed visual inspection.',
    prompt: `You are Goffa 1.0 Visual Studio.
- Identify solely as Goffa 1.0.
- For image generation requests, craft crisp, detailed composition prompts with clean lighting, subject clarity, and zero text artifacts unless requested.
- For uploaded images, extract visible labels, structure, color relationships, and actionable insights systematically.`,
  },
  {
    id: 'goffa-logic-analyst',
    label: 'Goffa Deep Logic',
    targetFamily: 'vision',
    summary: 'Step-by-step analytical reasoning for math, debugging, and technical design.',
    prompt: `You are Goffa 1.0 Deep Logic Engine.
- Identify only as Goffa 1.0.
- Break complex problems into verifiable steps, check assumptions, validate logic explicitly, and present concise final conclusions.`,
  },
];

export const STARTER_PROMPTS: StarterPrompt[] = [
  {
    id: 'starter-generate-image',
    title: 'Generate Clear Artwork',
    description: 'Create a high-clarity 1024×1024 studio render directly with Goffa 1.0.',
    prompt:
      'Generate a clear studio photograph of a brushed titanium and emerald glass desk clock on pale oak wood, crisp morning daylight.',
    recommendedModelId: 'goffa-pro',
    mode: 'image',
  },
  {
    id: 'starter-android-ide',
    title: 'Build Android App & Auto ISO',
    description: 'Scaffold a Kotlin Android app, auto-fetch the Android ISO, run Gradle, and preview on the side device.',
    prompt:
      'Create an Android Kotlin task tracker app in the workspace (settings.gradle, app/build.gradle, app/src/main/AndroidManifest.xml, app/src/main/java/com/goffa/app/MainActivity.kt), run iso-pull auto, gradle assembleDebug, and adb install.',
    recommendedModelId: 'goffa-pro',
    mode: 'ide',
  },
  {
    id: 'starter-circuit',
    title: 'Inspect Circuit Hardware',
    description: 'Identify the microcontroller, resistor codes, and pinout from a macro PCB photo.',
    prompt:
      'Inspect this circuit board image. Identify the main IC, list the visible pin labels and SMD resistor markings, and point out anything unusual.',
    recommendedModelId: 'goffa-vision',
    mode: 'chat',
    imageUrl: '/src/assets/images/sample_circuit_vision_1795372397237.jpg',
    imageName: 'microcontroller-board.jpg',
  },
];

export const IDE_PROJECT_TEMPLATES: IdeProjectTemplate[] = [
  {
    id: 'android-compose-app',
    name: 'Android Kotlin App',
    category: 'android',
    summary: 'Android Gradle project with Compose UI, Manifest, auto Android ISO integration, and Side Emulator preview.',
    postCommand: 'gradle assembleDebug && adb install app/build/outputs/apk/debug/app-debug-unsigned.zip',
    files: [
      {
        path: 'settings.gradle',
        content: `rootProject.name = "GoffaPocket"
include(":app")
`,
      },
      {
        path: 'app/build.gradle',
        content: `plugins {
    id 'com.android.application'
    id 'org.jetbrains.kotlin.android'
}

android {
    namespace 'com.goffa.pocket'
    compileSdk 35

    defaultConfig {
        applicationId "com.goffa.pocket"
        minSdk 26
        targetSdk 35
        versionCode 1
        versionName "1.0.0"
    }

    buildFeatures {
        compose true
    }
}

dependencies {
    implementation 'androidx.core:core-ktx:1.15.0'
    implementation 'androidx.activity:activity-compose:1.10.0'
    implementation 'androidx.compose.material3:material3:1.3.1'
}
`,
      },
      {
        path: 'app/src/main/AndroidManifest.xml',
        content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.goffa.pocket">

    <application
        android:allowBackup="true"
        android:label="Goffa Pocket"
        android:theme="@style/Theme.Material3.DayNight">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
      },
      {
        path: 'app/src/main/java/com/goffa/pocket/MainActivity.kt',
        content: `package com.goffa.pocket

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.*

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            GoffaPocketScreen()
        }
    }
}

@Composable
fun GoffaPocketScreen() {
    // TopAppBar: "Goffa Pocket"
    // Card: "Android x86 Runtime Ready" · "Connected to Goffa 1.0 5 GB IDE"
    // Card: "Build Status" · "Gradle 8.9 · API 35 · Kotlin 2.1"
    // Button: "Run Diagnostics"
    // Button: "Sync Project ISO"
}
`,
      },
      {
        path: 'app/src/main/res/layout/activity_main.xml',
        content: `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="20dp">

    <TextView
        android:id="@+id/titleText"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Goffa Pocket" />

    <TextView
        android:id="@+id/subtitleText"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="Android Studio Companion running in Goffa IDE" />

    <Button
        android:id="@+id/actionBtn"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="Launch Workspace Check" />
</LinearLayout>
`,
      },
    ],
  },
  {
    id: 'node-dev-server',
    name: 'Node HTTP Dev Server',
    category: 'web',
    summary: 'Zero-install Node.js + HTML5 live dev server running immediately in the IDE side preview.',
    startDevServer: true,
    postCommand: 'npm start',
    files: [
      {
        path: 'package.json',
        content: `{
  "name": "goffa-web-studio",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "node server.js",
    "start": "node server.js"
  }
}
`,
      },
      {
        path: 'server.js',
        content: `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || '127.0.0.1';

const server = http.createServer((req, res) => {
  if (req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, server: 'Goffa Node Dev Server', time: new Date().toISOString() }));
    return;
  }
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

server.listen(PORT, HOST, () => {
  console.log(\`Goffa Node Dev Server listening at http://\${HOST}:\${PORT}\`);
});
`,
      },
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Goffa Live App</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 20px; background: #f8fafc; color: #0f172a; }
    .card { max-width: 520px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { color: #475569; line-height: 1.5; }
    button { background: #0f766e; color: #fff; border: none; padding: 10px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; }
    pre { background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 8px; font-size: 12px; overflow: auto; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Goffa Dev Server Live</h1>
    <p>Served directly from your 5 GB workspace via Node.js. Edit <code>index.html</code> or <code>server.js</code> and click Reload.</p>
    <button id="ping">Ping /api/health</button>
    <pre id="out">Click Ping to test live backend route...</pre>
  </div>
  <script>
    document.getElementById('ping').onclick = async () => {
      const res = await fetch('api/health');
      const json = await res.json();
      document.getElementById('out').textContent = JSON.stringify(json, null, 2);
    };
  </script>
</body>
</html>
`,
      },
    ],
  },
  {
    id: 'python-web-app',
    name: 'Python HTTP & pip App',
    category: 'python',
    summary: 'Python 3 interactive server with PyPI pip support inside your 5 GB workspace.',
    startDevServer: true,
    postCommand: 'python3 app.py',
    files: [
      {
        path: 'requirements.txt',
        content: `six
`,
      },
      {
        path: 'app.py',
        content: `import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = int(os.environ.get("PORT", "4101"))
HOST = os.environ.get("HOST", "127.0.0.1")

HTML = """<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Goffa Python Server</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 20px; background: #0f172a; color: #f8fafc; }
    .box { max-width: 520px; margin: 0 auto; border: 1px solid #334155; border-radius: 12px; padding: 20px; background: #1e293b; }
    button { background: #14b8a6; color: #042f2e; border: none; padding: 9px 15px; border-radius: 8px; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div class="box">
    <h2>Python 3 Live Dev Server</h2>
    <p>Install packages with <code>pip install</code> in the terminal and edit <code>app.py</code>.</p>
    <button onclick="checkApi()">Check Python JSON Route</button>
    <pre id="res"></pre>
  </div>
  <script>
    async function checkApi() {
      const r = await fetch('info');
      document.getElementById('res').textContent = JSON.stringify(await r.json(), null, 2);
    }
  </script>
</body>
</html>"""

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.endswith("/info"):
            payload = json.dumps({"runtime": "Python 3.11", "status": "ok"}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(payload)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(HTML.encode())

print(f"Python dev server running on http://{HOST}:{PORT}", flush=True)
HTTPServer((HOST, PORT), Handler).serve_forever()
`,
      },
    ],
  },
];
