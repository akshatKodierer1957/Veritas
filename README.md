# VERITAS Local Web v1.2 — Python 3.14 / Windows 11 edition

A local FastAPI web application for code similarity and repository provenance review. Frontend is plain HTML/CSS/JavaScript. Supported file types: Python, Jupyter notebooks, Java, C, C++, JavaScript/JSX.

## Included
- GitHub candidate discovery (up to 10 repositories)
- Lexical token, normalized-token and identifier similarity
- Optional MiniLM embeddings: `sentence-transformers/all-MiniLM-L6-v2`
- Optional GraphCodeBERT contextual embeddings: `microsoft/graphcodebert-base`
- File-pair comparison and unified diff
- Optional LLM restructuring explanation using Ollama or an OpenAI-compatible API
- Sampled commits, PRs, contributors, forks, branches and tags
- Dashboard and downloadable JSON/PDF reports
- SQLite is not used in this build; reports are persisted as JSON under `reports/`.

## Windows 11 setup (Python 3.14)
1. Install **Python 3.14** (64-bit) from python.org — tick "Add python.exe to PATH" and keep the `py` launcher — plus **Git for Windows**, and optionally Ollama.
2. Extract the ZIP, e.g. to `C:\Users\adi\Downloads\VERITAS_Local_Web_v1.2`. Avoid very deep folder paths.
3. Double-click `install.bat` (it uses `py -3.14`, falling back to any Python 3). Or manually in PowerShell:
   ```powershell
   py -3.14 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install --upgrade pip
   python -m pip install -r requirements.txt
   Copy-Item .env.example .env
   ```
4. Edit `.env`; set `GITHUB_TOKEN` (recommended, optional for public repo access).
5. For MiniLM and GraphCodeBERT run `install_ml.bat` (`python -m pip install -r requirements-ml.txt`). All ML dependencies, including PyTorch, publish Windows wheels for CPython 3.14. This is a multi-GB download.
6. Start with `start.bat`, then open `http://127.0.0.1:8000`. Stop with Ctrl+C.

If PowerShell blocks activation: `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`.

### What changed for 3.14
- Dependency floors raised to versions that ship cp314 wheels (`numpy>=2.3.2`, `pydantic>=2.12`, `reportlab>=4.4`, `torch>=2.9`, ...). The old `numpy>=1.26` and `pydantic>=2.8` cannot install on 3.14.
- Fixed a literal `\n` in `requirements.txt` and `.gitignore`.
- Windows: `git clone` is non-interactive, long-path aware and UTF-8 safe; temp clones are now actually deleted (git's read-only pack files used to block cleanup); `.env` loads from the project folder regardless of the working directory; report IDs are validated; PDF export escapes `&`/`<`.

## GraphCodeBERT and MiniLM — what they do
**MiniLM** encodes source excerpts into compact semantic vectors using Sentence Transformers. The app compares cosine similarity across files. It is a general sentence embedding model, not a code-plagiarism classifier.

**GraphCodeBERT** is loaded through Hugging Face Transformers (`AutoTokenizer`, `AutoModel`). It was pretrained with code/data-flow objectives. In this implementation the model's contextual token vectors are mean-pooled and compared by cosine similarity. It does **not** construct explicit parser-derived data-flow graphs at inference time; therefore this should not be described as full graph/data-flow analysis.

When both are loaded, pair score = 45% lexical + 35% GraphCodeBERT + 20% MiniLM. When only one embedding model is available, the blend is adjusted in `app/services/code.py`. If models fail to load, the dashboard reports their status and falls back to lexical score.

Set model options in `.env`:
```dotenv
ENABLE_MINILM=true
MINILM_MODEL=sentence-transformers/all-MiniLM-L6-v2
ENABLE_GRAPHCODEBERT=true
GRAPHCODEBERT_MODEL=microsoft/graphcodebert-base
MODEL_DEVICE=auto
MODEL_MAX_LENGTH=512
```
Model packages are installed locally in `.venv`; model weights download on first use from Hugging Face and are cached in your user cache, not inside the project ZIP. Allow several GB free disk for PyTorch plus model cache. CPU works but may be slow; GPU needs a compatible PyTorch/CUDA build.

## LLM restructuring review
The LLM is separate from MiniLM/GraphCodeBERT. It explains observed naming, structural, semantic, style, control-flow and data-flow differences from matched code and diffs. It cannot establish whether AI wrote the code.

Ollama:
```powershell
ollama pull qwen2.5-coder:7b
```
Configure `.env` with `LLM_PROVIDER=ollama`, `OLLAMA_MODEL=qwen2.5-coder:7b`, and keep Ollama running.

Or use an OpenAI-compatible API with `LLM_PROVIDER=openai_compatible`, `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`. API charges may apply. Never share or commit `.env`.

## Dashboard
After an analysis the page opens an interactive report (plain SVG/JS, no internet or CDN needed):
- **Authenticity score (0-100)** with an animated gauge, a band (Low overlap / Moderate / High / Near-duplicate) and an **evidence-confidence** badge. Open "How is this calculated?" to see the inputs.
- **Pie charts:** match strength of the top file pairs (click a slice to list those pairs) and each candidate's share of the similarity signal (click to explore it). A slider flags pairs at or above a chosen similarity.
- **Candidate bar chart** (sort by similarity, stars or name), **Explore matches** (radar profile per candidate, sortable and searchable file-pair table, expandable rows with per-metric bars and the LLM summary), **Provenance** timeline (created to last push, sampled commits) and the LLM review cards.
- **Copy summary** puts a short text summary on your clipboard. The address bar keeps `#r=<report id>`, so a reload or a bookmark reopens the same report from `reports/`.
- Click **Preview demo** (or open `http://127.0.0.1:8000/#demo`) to explore the dashboard instantly with clearly labelled synthetic data.

The score is a transparent heuristic: `authenticity = 100 - (0.5 x top candidate + 0.2 x top-3 average + 0.3 x strongest single file match)`. It is computed in `app/services/scoring.py` and stored in the report, so the page, the JSON and the PDF always agree. It prioritises what a human should review; it is **not** a verdict about originality or authorship. If no candidate could be compared the page shows "n/a" rather than a misleading 100.

## Speed and progress
The page shows the current stage and elapsed time while an analysis runs (the same lines print in the terminal window). Typical costs:
- **First run with ML installed:** model weights (~1 GB) download once; the stage reads "Loading ML models". Later runs reuse the cache.
- **Comparison:** each target file is fully compared against its `SHORTLIST_PER_FILE` (default 3) most similar candidate files, chosen by a cheap rename-proof pre-filter, instead of against every file. On realistic data this finds renamed/edited copies as reliably as the exhaustive method and gives identical repository scores, but is ~20x faster.
- **GraphCodeBERT on CPU** is the slowest optional part. For a quicker run set `ENABLE_GRAPHCODEBERT=false` in `.env`, or install a CUDA build of PyTorch.
- **LLM reviews:** each can take minutes on CPU with a 7B Ollama model. `MAX_LLM_REVIEWS` (default 6) caps the count, `LLM_TIMEOUT` (default 240 s) caps each call, and after two consecutive failures the rest are skipped. Set `LLM_PROVIDER=none` to disable the LLM.
- **GitHub token:** without `GITHUB_TOKEN` the API allows only 60 requests/hour, which one analysis can exceed, leaving provenance sections empty. Set a token.
- More speed: lower `MAX_FILES_PER_REPO`, `MAX_LEX_TOKENS` (default 3000) or `SHORTLIST_PER_FILE`.

## What output contains
1. **Similarity:** top 10 discovered candidates, matched files, lexical/embedding scores and combined heuristic.
2. **LLM restructuring:** up to `MAX_LLM_REVIEWS` file-pair reviews (default 6, 2 pairs per candidate maximum), LLM explanation and diff.
3. **Provenance:** repository metadata and sampled recent commits, pull requests, contributors, forks, branches and tags.

## Limitations / responsible interpretation
- Candidate search is not exhaustive; GitHub API search may miss relevant repositories.
- Activity endpoints are sampled (up to ten records); PR patch/diff mining and complete commit-history analysis are not implemented.
- Shallow clone is used.
- Similarity is not a plagiarism probability or verdict.
- Common tutorials, coursework, group projects, templates and independently implemented algorithms can create similarity; interpret matches in context.
- Cross-language semantic equivalence is not implemented.
- AI authorship cannot reliably be detected from code text alone.
- No 87% accuracy claim is made. Validate using labelled project-separated data and report precision, recall, F1 and false-positive rates before making accuracy claims.

## API / token
A GitHub token is optional for public repository metadata but helps rate limits. Search and API quotas are governed by GitHub. This application does not bypass limits.

## Tests
```powershell
python -m unittest discover -s tests -v
```

## Research references
- Feng et al., CodeBERT, EMNLP Findings 2020: https://arxiv.org/abs/2002.08155
- Guo et al., GraphCodeBERT, ICLR 2021: https://arxiv.org/abs/2009.08366
- Reimers & Gurevych, Sentence-BERT, EMNLP-IJCNLP 2019: https://arxiv.org/abs/1908.10084
- Transformers docs: https://huggingface.co/docs/transformers
- Sentence Transformers docs: https://www.sbert.net/
- GitHub REST API docs: https://docs.github.com/en/rest
- Ollama: https://ollama.com/
