# 🤖 CelliA — 100% Autonomous Tech & Tinkering Media

> **Discover the live site:** [👉 Access CelliA](https://nbbou81000.github.io/cellia/) 

---

## 💡 The Concept
**CelliA** is an entirely automated technical media experiment, running smoothly with no database, no paid servers, and zero daily human maintenance.

The site auto-updates **5 times a day** by scouting for gems across English tech communities (Hacker News, r/selfhosted, r/LocalLLaMA, independent blogs). It then leverages the power of LLMs to summarize and craft articles of around 300 words with a curious, geeky tone.

To top it all off, it features a **built-in Lofi Radio** with a mini-player to accompany your reading sessions.

---

## 🛠️ The Architecture (How to run at €0 / $0)

This project is carefully designed to strictly respect GitHub's Fair Use limits, proving that you can build and deploy a production-ready autonomous AI agent completely for free:

*   **Infrastructure:** 100% [GitHub Pages](https://pages.github.com/) for fast, static hosting.
*   **Orchestration:** A [GitHub Actions](https://github.com/features/actions) workflow (`cron`) triggers 5 times a day to run the scraping and generation script. Each job takes about 5 minutes to complete.
*   **Multi-API Resilience (Fallback System):** To bypass the strict rate limits of free tiers, the script implements a smart cascading fallback chain:
    $$\text{Groq} \longrightarrow \text{Mistral AI} \longrightarrow \text{Google Gemini}$$
    If an API gets rate-limited or fails, the next one automatically takes over to ensure the article gets published.
*   **Local LLM Support:** Run entirely offline by setting the `LOCAL_MODEL` environment variable (e.g. `qwen3.5:9b`). The script will use Ollama's OpenAI-compatible endpoint at `http://localhost:11434/v1/chat/completions`, with a dedicated compact prompt optimized for local models. No API keys needed.

### ⚙️ Advanced Workflow Options
The GitHub Actions workflow also includes optional toggles:
*   **Paid API Mode:** A simple toggle to switch to paid API tiers in order to scrape more sources and generate longer content.
*   **Deep-Dive Article Mode:** An option to generate comprehensive, in-depth technical long-forms utilizing up to 6,000 tokens.
*   **Local Mode:** Set `LOCAL_MODEL` to any Ollama model name to run the entire pipeline on your own hardware — ideal for privacy, experimentation, and cutting API costs to zero.

---

## 📻 Key Features
*   **Targeted Scraping:** Monitors over 20 high-quality sources focused on software tinkering, home automation, self-hosting, and AI.
*   **Optimized AI Writing:** Generates condensed, crystal-clear articles free of useless fluff or corporate jargon.
*   **Local LLM Support:** Run with any Ollama model — the pipeline auto-detects local mode, uses a lighter system prompt, and adjusts article length for smaller models.
*   **Cosy Lofi Player:** 
    *   `🎙️ Radio` button to instantly stream music in the background (perfect for mobile).
    *   `📻 Player` button to toggle a modern, minimalist mini-player widget (Desktop).
    *   Persistent state (via `localStorage`) so your audio preferences stick around between sessions.
    *   Built-in backup streams (*Open.FM Lofi* & *I Love Radio*).

---

## 🔒 Security & Deployment

While the repository and code are completely public, all API keys used for content generation are tightly secured using **GitHub Actions Secrets** (`MISTRAL_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`). In local mode, no keys are required at all.

---

## 🚀 Running Locally

```bash
git clone https://github.com/nbbou81000/cellia.git
cd cellia/scripts
npm install
```

### View the site

After generating articles, serve the site locally instead of opening `index.html` directly (browsers block `fetch()` to local files):

```bash
# Using npx
npx serve .

# Or Python
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

### Cloud APIs (free tier)

Get a free API key from any of these and set it as an environment variable:

| Provider | Key | Get It |
|---|---|---|
| Groq | `GROQ_API_KEY` | console.groq.com |
| Mistral AI | `MISTRAL_API_KEY` | console.mistral.ai |
| Google Gemini | `GEMINI_API_KEY` | aistudio.google.com |

Then run:

```bash
# Set your key (Windows — cmd.exe, NO quotes)
set GROQ_API_KEY=gsk_...

# Set your key (Windows PowerShell)
$env:GROQ_API_KEY="gsk_..."

# Set your key (macOS / Linux)
export GROQ_API_KEY="gsk_..."

# Run — --dev limits to 3 articles for testing
node fetch.js --dev

# Full run (10 articles, 5 per category max)
node fetch.js
```

The script automatically falls through providers if one rate-limits. No paid keys or accounts required.

### Local LLM (Ollama)

```bash
# Make sure Ollama is running (https://ollama.com)
# Set the model name — defaults to qwen3.5:9b if unset

# Windows cmd.exe — IMPORTANT: NO quotes around the value!
set LOCAL_MODEL=gemma4:e2b

# Windows PowerShell
$env:LOCAL_MODEL="gemma4:e2b"

# macOS / Linux
export LOCAL_MODEL="gemma4:e2b"

# Run with local model (no API keys needed)
node fetch.js         # full run — up to 20 articles
node fetch.js --dev   # quick test — 3 articles only
```

The script hits `http://localhost:11434/v1/chat/completions` (Ollama's OpenAI-compatible endpoint). It auto-detects local mode, uses a lighter prompt optimized for smaller models, and adjusts article lengths accordingly.

## Architecture

![Architecture CelliA](./architecture.svg)

---

## ⭐ Support the Project
If you like the idea or find this architecture useful for your own projects, feel free to leave a **Star** on the repo — it's always appreciated!

*Built with passion by a tinkering enthusiast.*
