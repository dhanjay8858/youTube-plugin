# YouTube AI Chat (Extension + RAG Backend)

YouTube AI Chat is a complete, production-ready Chrome Extension (Manifest V3) that enables Retrieval-Augmented Generation (RAG) chat with any currently opened YouTube video using a local Python FastAPI backend.

The extension scrapes the YouTube video ID, triggers a backend transcript indexing process (which fetches captions, chunks them, generates vector embeddings, and stores them in FAISS), and hosts a premium dark-mode chat interface to ask questions directly about the video content.

---

## 📂 Project Structure

```text
youTube-plugin/
├── manifest.json         # Extension configuration & permission declarations
├── popup.html            # Extension popup layout (brand, loader, chat log, overlay)
├── popup.css             # ChatGPT-style slate-dark mode stylesheet
├── popup.js              # Event handling, tabs query, storage sync, copy/retry logic
├── content.js            # Content script to extract YouTube video title from page DOM
├── utils.js              # Video ID parser, HTML escape, and secure Markdown parser
├── main.py               # FastAPI RAG backend wrapping LangChain & FAISS
├── .env                  # local secret config for API key (IGNORED BY GIT)
├── .gitignore            # Git configuration to ignore credentials and caches
├── generate_icons.ps1    # Helper PowerShell script to draw icons
└── icons/                # Extension logo image files
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## 🔒 Security & Git Setup (Important)

Your project contains sensitive API keys. To ensure they are never leaked to public repositories:
1. **`.env`**: Stores the `GEMINI_API_KEY`. This file is loaded locally by `main.py` and is **never** uploaded to GitHub.
2. **`.gitignore`**: Already configured to block `.env`, python caches (`__pycache__/`), compiled files, and virtual environments (`.venv/`) from being staged or committed.

> [!IMPORTANT]
> When sharing the project or pushing to a public repository, keep your `.env` file local. You can create a `.env.example` file to show other developers what variables they need to configure.

---

## 🚀 Installation & Run Guide

### 1. Generate Extension Icons
If the icons have not been created, open PowerShell in this directory and execute the script:
```powershell
powershell -ExecutionPolicy Bypass -File .\generate_icons.ps1
```
This draws the extension logo assets at 16x16, 48x48, and 128x128 pixel sizes inside the `icons/` folder.

---

### 2. Run the FastAPI Backend Server

#### A. Install Backend Dependencies
Make sure you have Python installed, then install the required web framework and LangChain AI packages:
```bash
pip install fastapi uvicorn youtube-transcript-api langchain-community langchain-google-genai faiss-cpu tiktoken langchain-ollama ollama python-dotenv
```

#### B. Setup Ollama (Local Embeddings)
The backend uses **Ollama** locally to generate embeddings.
1. Download and start [Ollama](https://ollama.com).
2. Pull the embedding model in your terminal:
   ```bash
   ollama pull nomic-embed-text:v1.5
   ```

#### C. Run the Server
Start the FastAPI server inside this folder:
```bash
python main.py
```
*(The server starts locally at `http://localhost:8000`)*.

---

### 3. Load the Chrome Extension

1. Open Google Chrome and go to the Extensions page: `chrome://extensions/`.
2. Turn on **Developer mode** (toggle in the top-right corner).
3. Click the **Load unpacked** button (top-left corner).
4. Select this project folder (`youTube-plugin`) in the dialog.
5. Open any YouTube watch video page (e.g. `https://www.youtube.com/watch?v=k13WK0bxQP0`).
6. Click your extension icon to index and chat!

---

## ⚡ Troubleshooting Backend Connection
- **"Backend server offline" inline error**: Ensure your terminal is running `python main.py` and Uvicorn lists `http://localhost:8000`.
- **CORS Errors**: The FastAPI app has CORS middleware enabled allowing origins (`allow_origins=["*"]`), which prevents Chrome from block-checking cross-site fetches. Do not remove this from `main.py`.
