::: {align="center"}
# VERITAS

### Repository Originality & Code Provenance Analyzer

**Look beyond matching lines. Investigate code similarity, repository
context, and observable transformations.**

A local-first research prototype for comparing a GitHub repository
against discoverable public repositories using lexical signals, code
embeddings, repository metadata, and optional LLM-assisted explanations.

`<br/>`{=html}

**Python 3.14 · FastAPI · MiniLM · GraphCodeBERT · Ollama · Vanilla
JavaScript**
:::

------------------------------------------------------------------------

## Contents

-   [Introduction](#introduction)
-   [Why VERITAS?](#why-veritas)
-   [What it does](#what-it-does)
-   [How the analysis works](#how-the-analysis-works)
-   [Scoring and metrics](#scoring-and-metrics)
-   [Research benchmarks and
    comparison](#research-benchmarks-and-comparison)
-   [Technology stack](#technology-stack)
-   [Installation](#installation)
-   [Configuration](#configuration)
-   [Running VERITAS](#running-veritas)
-   [Understanding the dashboard](#understanding-the-dashboard)
-   [API endpoints](#api-endpoints)
-   [Project structure](#project-structure)
-   [Performance notes](#performance-notes)
-   [Limitations and responsible use](#limitations-and-responsible-use)
-   [Testing](#testing)
-   [Research references](#research-references)

------------------------------------------------------------------------

## Introduction

Code similarity is not always easy to interpret. Two repositories may
share code because they were forked, built from the same tutorial,
developed as a team, or independently implemented from the same
specification. Conversely, copied code may be renamed, reformatted,
reorganized, or lightly refactored to make direct textual comparison
less useful.

**VERITAS** is designed to help reviewers investigate these cases.

Given a public GitHub repository URL, VERITAS:

1.  Retrieves repository metadata and searches GitHub for potentially
    related repositories.
2.  Clones the target and candidate repositories for local source-code
    analysis.
3.  Compares supported source files using lexical and optional
    embedding-based similarity.
4.  Ranks candidate repositories and highlights the strongest file-level
    matches.
5.  Collects sampled repository history and metadata as provenance
    context.
6.  Optionally asks a local or OpenAI-compatible language model to
    explain observable differences between selected code pairs.
7.  Produces an interactive report with downloadable JSON and PDF
    exports.

VERITAS is an **evidence-discovery and review tool**, not an automated
plagiarism judge. Its scores are heuristic indicators intended to help a
human decide what deserves closer inspection.

## Why VERITAS?

Traditional text comparison can miss code that has been renamed or
reorganized. A semantic embedding by itself can also overstate
similarity between unrelated implementations of common algorithms or
boilerplate.

VERITAS combines several kinds of evidence rather than relying on one
signal:

  -----------------------------------------------------------------------
  Evidence layer                      What it contributes
  ----------------------------------- -----------------------------------
  Lexical similarity                  Token sequence, normalized tokens,
                                      and identifier overlap

  Code representations                Optional GraphCodeBERT and MiniLM
                                      embedding similarities

  Candidate discovery                 Public GitHub repository search and
                                      candidate ranking

  File-level evidence                 Likely corresponding files,
                                      per-metric scores, and unified
                                      diffs

  Repository context                  Sampled commits, pull requests,
                                      contributors, forks, branches, and
                                      tags

  LLM-assisted review                 Explanations of visible naming,
                                      structural, semantic, style,
                                      control-flow, and data-flow
                                      differences
  -----------------------------------------------------------------------

The goal is not to claim that one metric proves copying. The goal is to
make multiple, inspectable signals available in one workflow.

## What it does

### Repository comparison

-   Accepts a public GitHub repository URL.
-   Searches for up to **10 candidate repositories** by default.
-   Clones repositories with Git using shallow clones.
-   Supports Python, Jupyter Notebook, Java, C, C++, JavaScript, and JSX
    files.
-   Skips common generated, dependency, and environment directories.
-   Limits the number and size of files processed to keep analysis
    bounded.

### Similarity analysis

-   Token-sequence similarity.
-   Normalized-token similarity, reducing the impact of changed string
    literals and numeric constants.
-   Identifier overlap.
-   Optional MiniLM embedding similarity.
-   Optional GraphCodeBERT contextual embedding similarity.
-   File-pair shortlist and ranked candidate results.

### Repository provenance context

VERITAS collects available repository metadata and samples up to ten
records from selected GitHub history endpoints, including:

-   Commits
-   Pull requests
-   Contributors
-   Forks
-   Branches
-   Tags

This is contextual evidence, not a complete reconstruction of repository
history.

### LLM-assisted restructuring review

For selected high-similarity file pairs, the configured LLM receives the
metrics, a unified diff, and excerpts from both files. It is prompted to
describe observable transformations and provide evidence-based
explanations.

Supported providers:

-   **Ollama** for local inference.
-   **OpenAI-compatible APIs** for a configured external endpoint.
-   `none` to disable LLM reviews.

The LLM review is optional. It does not establish whether a person or an
AI system authored the code.

### Reports and dashboard

-   Interactive browser dashboard.
-   Authenticity/overlap heuristic and evidence-coverage indicator.
-   Candidate ranking and file-pair exploration.
-   Per-metric visualizations and unified diffs.
-   Provenance timeline and LLM review cards.
-   Downloadable JSON and PDF reports.
-   Demo dashboard populated with clearly labelled synthetic data.

------------------------------------------------------------------------

## How the analysis works

``` text
                 Public GitHub repository URL
                              |
                              v
                 Repository metadata lookup
                              |
                              v
                 Candidate repository search
                              |
                 +------------+------------+
                 |                         |
                 v                         v
           Target repository        Candidate repositories
                 |                         |
                 +------------+------------+
                              |
                              v
                     Source file extraction
                              |
                              v
                 Token and feature preparation
                              |
                              v
                  Fast file-pair shortlisting
                              |
                              v
               Lexical + optional embedding scores
                              |
                              v
                 Candidate and file-pair ranking
                              |
                 +------------+------------+
                 |                         |
                 v                         v
           GitHub provenance       Optional LLM review
                 |                         |
                 +------------+------------+
                              |
                              v
                    JSON / PDF / dashboard
```

### 1. Candidate discovery

VERITAS uses the GitHub REST API to search for repositories using
signals derived from the target repository's name, language, and
description. The target repository itself is excluded from the candidate
list.

Candidate discovery is intentionally bounded and is not an exhaustive
search of GitHub.

### 2. Source extraction and preprocessing

Supported files are extracted from shallow clones. Common dependency and
build directories are excluded. Jupyter notebooks are reduced to their
code cells.

The implementation applies configurable file-count, per-file-size, and
total-size limits.

### 3. Fast file-pair shortlisting

Comparing every target file against every candidate file can become
expensive. VERITAS first uses a lightweight pre-filter to select the
most promising candidate files for each target file.

The pre-filter combines:

-   50% structure-only token 6-gram overlap, with identifiers
    abstracted.
-   30% normalized token 4-gram overlap.
-   20% identifier-set overlap.

By default, the **top three candidate files per target file** proceed to
the more expensive comparison stage. This is a computational shortcut;
it can miss a relevant match if the pre-filter ranks it too low.

### 4. Lexical comparison

The lexical component combines three measurements:

  Metric                                   Weight
  -------------------------------------- --------
  Token sequence similarity                   35%
  Normalized token sequence similarity        50%
  Identifier overlap                          15%

Normalization replaces string literals and numeric constants with
placeholders before comparison. This can help surface similarities
despite superficial edits, but it can also increase similarity for code
that shares common patterns.

### 5. Embedding comparison

When enabled, VERITAS can load:

-   `microsoft/graphcodebert-base`
-   `sentence-transformers/all-MiniLM-L6-v2`

The embedding similarities are calculated for shortlisted file pairs and
combined with the lexical signal.

**Implementation detail:** GraphCodeBERT was pretrained using
data-flow-aware objectives. In this VERITAS implementation, its
contextual token representations are mean-pooled and compared using
cosine similarity. VERITAS does **not** construct parser-derived
data-flow graphs at inference time, and it does not use the benchmark's
fine-tuned clone-classification head.

MiniLM is a general-purpose sentence embedding model, not a
code-plagiarism classifier.

### 6. LLM-assisted explanation

The LLM is a separate analysis stage. It receives selected code pairs,
similarity metrics, and a unified diff, then returns a structured
explanation of visible differences.

It is used to support interpretation---not to calculate the embedding
scores, prove copying, or detect AI authorship.

------------------------------------------------------------------------

## Scoring and metrics

VERITAS exposes two distinct kinds of numbers. They should not be
confused.

### File-pair combined similarity

When both embedding models are loaded, the combined file-pair score is:

  Signal                       Weight
  -------------------------- --------
  Lexical combined score          45%
  GraphCodeBERT similarity        35%
  MiniLM similarity               20%

If only one embedding model is available, the implementation adjusts the
blend:

  Available signals      Lexical   GraphCodeBERT   MiniLM
  -------------------- --------- --------------- --------
  Both embeddings            45%             35%      20%
  GraphCodeBERT only         65%             35%      ---
  MiniLM only                75%             ---      25%
  Neither embedding         100%             ---      ---

These are **hand-selected heuristic weights**, not weights learned from
a labelled plagiarism dataset and not calibrated probabilities.

### Repository-level authenticity heuristic

The report calculates an overlap index using:

-   `top1`: similarity score of the highest-ranked candidate repository.
-   `top3`: average score of the three highest-ranked candidate
    repositories (or fewer if fewer are available).
-   `peak`: strongest individual file-pair combined score found among
    usable candidates.

``` text
overlap_index = 0.50 × top1
              + 0.20 × top3
              + 0.30 × peak

authenticity_score = 100 − overlap_index
```

The resulting score is bounded between 0 and 100.

    Authenticity score Dashboard band
  -------------------- ------------------
               70--100 Low overlap
              45--69.9 Moderate overlap
              20--44.9 High overlap
               0--19.9 Near-duplicate

If no candidate can be compared successfully, VERITAS reports
**Insufficient evidence** instead of assigning an artificial score of
100.

### Evidence confidence

The Low / Medium / High evidence-confidence label is based on the amount
of evidence available to the run: number of usable candidate
repositories, loaded embedding models, and number of target files
analysed.

It is **not** a statistical confidence interval, probability of
plagiarism, or measured model certainty.

------------------------------------------------------------------------

## Research benchmarks and comparison

VERITAS uses ideas from research on code representation and clone
detection. The published results below provide scientific context for
the underlying model families; they are **not VERITAS evaluation
results**.

### Published code-clone benchmark results

Microsoft's GraphCodeBERT clone-detection implementation reports the
following BigCloneBench test results:

  Method            Precision   Recall          F1
  --------------- ----------- -------- -----------
  ASTNN                 0.920    0.940       0.930
  CodeBERT              0.947    0.934       0.941
  GraphCodeBERT         0.948    0.952   **0.950**

**Source:** Microsoft, [GraphCodeBERT clone-detection implementation and
results](https://github.com/microsoft/CodeBERT/tree/master/GraphCodeBERT/clonedetection).
The repository describes a binary clone-classification task on
BigCloneBench and documents a fine-tuning pipeline.

These numbers must be interpreted carefully:

-   They are results from the benchmark's own training and evaluation
    setup.
-   The GraphCodeBERT benchmark fine-tunes a clone-detection model;
    VERITAS currently uses a pretrained GraphCodeBERT encoder with mean
    pooling and cosine similarity.
-   Therefore, the published 0.950 F1 score must **not** be presented as
    VERITAS's F1 score or expected accuracy.

### What the research supports

  -----------------------------------------------------------------------
  Research                Published finding       Relevance to VERITAS
  ----------------------- ----------------------- -----------------------
  GraphCodeBERT (Guo et   Introduces              Motivates using code
  al., 2021)              data-flow-aware         representations
                          pretraining and         informed by
                          evaluates code search,  relationships between
                          clone detection,        variables, rather than
                          translation, and        relying only on raw
                          refinement.             token strings.

  CodeBERT (Feng et al.,  Demonstrates pretrained Provides a related
  2020)                   representations for     pretrained-code-model
                          programming-language    baseline and research
                          tasks, including code   context.
                          search and              
                          documentation           
                          generation.             

  Sonnekalb et al. (ASE   Reports that CodeBERT   Supports caution about
  2022)                   clone-detection         generalization and the
                          performance can drop    need for
                          when evaluated on       project-separated
                          different code snippets evaluation.
                          and functionality       
                          subsets.                

  Reimers & Gurevych      Introduces              Provides background for
  (2019)                  Sentence-BERT, enabling embedding-based
                          sentence embeddings to  similarity; it does not
                          be compared efficiently validate MiniLM as a
                          with cosine similarity. code-plagiarism
                                                  detector.
  -----------------------------------------------------------------------

### How VERITAS is positioned

VERITAS is not claimed to outperform GraphCodeBERT, CodeBERT, ASTNN, or
established clone-detection systems on a standard benchmark. Its
intended contribution is a **repository-level evidence workflow** that
brings several kinds of information together:

  -----------------------------------------------------------------------
  Capability              Standalone              VERITAS
                          clone-detection         
                          benchmark               
  ----------------------- ----------------------- -----------------------
  Compare code pairs      Yes                     Yes

  Rank likely matching    Depends on task setup   Yes
  files                                           

  Search GitHub for       Not the focus of the    Yes, bounded search
  candidate repositories  cited benchmark         

  Combine lexical and     Model-dependent         Yes
  optional embedding                              
  signals                                         

  Show unified diffs for  Not the focus of the    Yes
  selected pairs          cited benchmark         

  Add sampled repository  Not the focus of the    Yes
  metadata/history        cited benchmark         

  Generate LLM            Not the focus of the    Optional
  explanations of         cited benchmark         
  observed changes                                

  Produce a               Not the focus of the    Yes
  repository-level        cited benchmark         
  heuristic report                                
  -----------------------------------------------------------------------

This is a comparison of **scope and workflow**, not a claim that VERITAS
is more accurate.

### Evaluation still required

To make a defensible accuracy claim, VERITAS needs a labelled,
repository-separated evaluation set containing examples such as:

-   Exact copies and renamed copies.
-   Refactored and structurally reorganized clones.
-   Common tutorial and coursework solutions.
-   Forks and shared team projects.
-   Boilerplate-heavy repositories.
-   Independently written implementations of the same functionality.
-   Non-clones with similar names, imports, or coding style.

The evaluation should keep related repositories out of both
training/tuning and test partitions, then report precision, recall, F1,
false-positive rate, and confidence intervals. Until that work is done,
no VERITAS accuracy percentage is claimed.

------------------------------------------------------------------------

## Technology stack

  Layer                      Technology
  -------------------------- -------------------------------------------
  Backend                    Python, FastAPI, Uvicorn
  Frontend                   HTML, CSS, vanilla JavaScript
  Repository access          Git, GitHub REST API
  Lexical analysis           Python tokenization and sequence matching
  Semantic representations   Sentence Transformers / MiniLM
  Code representations       Hugging Face Transformers / GraphCodeBERT
  Numerical operations       NumPy
  Local LLM                  Ollama
  Optional hosted LLM        OpenAI-compatible chat-completions API
  PDF reports                ReportLab
  Report persistence         JSON files in `reports/`

------------------------------------------------------------------------

## Installation

### Prerequisites

Install the following on Windows 11:

1.  **Python 3.14 (64-bit)** ---
    [python.org/downloads](https://www.python.org/downloads/). Enable
    **Add Python to PATH** during installation.
2.  **Git for Windows** ---
    [git-scm.com/download/win](https://git-scm.com/download/win).
3.  **Ollama** --- optional, only if you want local LLM restructuring
    reviews. [ollama.com/download](https://ollama.com/download).

> The core application can run without MiniLM, GraphCodeBERT, or an LLM.
> Git is required for cloning repositories. A GitHub token is optional
> but recommended to improve API rate limits.

### 1. Extract the project

Extract the ZIP to a short, writable path. For example:

``` text
C:\Projects\VERITAS
```

Open PowerShell in that directory.

### 2. Create and activate a virtual environment

``` powershell
py -3.14 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks activation, run this for the current terminal
session:

``` powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

### 3. Install core dependencies

``` powershell
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### 4. Create your environment file

``` powershell
Copy-Item .env.example .env
```

Open `.env` and configure the settings you need. Do not commit or share
`.env`.

### 5. (Optional) Install the ML dependencies

To enable MiniLM and GraphCodeBERT:

``` powershell
python -m pip install -r requirements-ml.txt
```

This installs PyTorch, Transformers, Sentence Transformers, and
supporting packages. It can require several gigabytes of downloads and
disk space. Model weights are downloaded from Hugging Face the first
time the models are loaded and cached locally.

If you want a lighter initial setup, leave the embedding options
disabled in `.env` and use lexical comparison first.

### 6. (Optional) Configure local Ollama

Install Ollama, then open PowerShell:

``` powershell
ollama pull qwen2.5-coder:7b
```

The `.env` settings should be:

``` dotenv
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5-coder:7b
```

Start Ollama if it is not already running:

``` powershell
ollama serve
```

If the command reports that port `11434` is already in use, an Ollama
server is likely already running. Do not launch a second server. Check
it with:

``` powershell
curl.exe http://127.0.0.1:11434/api/tags
ollama list
```

The API should return JSON listing `qwen2.5-coder:7b`.

### 7. Launch VERITAS

With `.venv` activated, run:

``` powershell
python run_veritas.py
```

Or double-click:

``` text
start.bat
```

Open the dashboard:

**http://127.0.0.1:8000**

Stop the server with `Ctrl + C`.

------------------------------------------------------------------------

## Configuration

All configuration is read from `.env` in the project root.

  -------------------------------------------------------------------------------------------
  Variable                 Default                                    Description
  ------------------------ ------------------------------------------ -----------------------
  `GITHUB_TOKEN`           Empty                                      Optional GitHub
                                                                      personal access token

  `MAX_CANDIDATES`         `10`                                       Maximum candidate
                                                                      repositories

  `MAX_FILES_PER_REPO`     `100`                                      Maximum source files
                                                                      read per repository

  `MAX_FILE_BYTES`         `200000`                                   Maximum individual file
                                                                      size

  `MAX_TOTAL_BYTES`        `10000000`                                 Maximum total source
                                                                      bytes per repository

  `ENABLE_MINILM`          `true`                                     Enable MiniLM
                                                                      embeddings

  `MINILM_MODEL`           `sentence-transformers/all-MiniLM-L6-v2`   MiniLM model identifier

  `ENABLE_GRAPHCODEBERT`   `true`                                     Enable GraphCodeBERT
                                                                      embeddings

  `GRAPHCODEBERT_MODEL`    `microsoft/graphcodebert-base`             GraphCodeBERT model
                                                                      identifier

  `MODEL_DEVICE`           `auto`                                     Resolve to CUDA when
                                                                      available, otherwise
                                                                      CPU

  `MODEL_MAX_LENGTH`       `512`                                      GraphCodeBERT tokenizer
                                                                      maximum length

  `LLM_PROVIDER`           `ollama`                                   `ollama`,
                                                                      `openai_compatible`, or
                                                                      `none`

  `OLLAMA_BASE_URL`        `http://localhost:11434`                   Local Ollama API
                                                                      address

  `OLLAMA_MODEL`           `qwen2.5-coder:7b`                         Installed Ollama model
                                                                      name

  `MAX_LLM_REVIEWS`        `6`                                        Maximum LLM file-pair
                                                                      reviews

  `LLM_TIMEOUT`            `240`                                      LLM request timeout in
                                                                      seconds

  `MAX_LEX_TOKENS`         `3000`                                     Token limit for
                                                                      sequence comparison

  `SHORTLIST_PER_FILE`     `3`                                        Candidate files fully
                                                                      compared per target
                                                                      file

  `FETCH_WORKERS`          `4`                                        Concurrent candidate
                                                                      download workers
  -------------------------------------------------------------------------------------------

### GitHub token

Without a token, GitHub's unauthenticated REST API rate limit is
generally 60 requests per hour. Authenticated limits are higher, subject
to GitHub's policies.

Create a token through [GitHub Settings → Developer
settings](https://github.com/settings/tokens). For public repository
analysis, use the minimum permissions required by your GitHub token
type. Store it only in `.env`.

### OpenAI-compatible provider

To use an external OpenAI-compatible endpoint, configure:

``` dotenv
LLM_PROVIDER=openai_compatible
LLM_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=your_key_here
LLM_MODEL=gpt-4o-mini
```

The provider may incur usage charges. Code excerpts included in LLM
requests are sent to the configured provider. Review its data-handling
terms before using private or sensitive source code.

To disable LLM reviews:

``` dotenv
LLM_PROVIDER=none
```

------------------------------------------------------------------------

## Running VERITAS

1.  Start Ollama if local LLM reviews are enabled.
2.  Activate `.venv`.
3.  Run `python run_veritas.py` or `start.bat`.
4.  Open `http://127.0.0.1:8000`.
5.  Paste a public GitHub repository URL.
6.  Start analysis and follow the progress stages.
7.  Explore candidate repositories, file matches, diffs, provenance, and
    optional LLM reviews.
8.  Download the JSON or PDF report when analysis completes.

### Demo mode

To explore the dashboard without running a repository analysis, use:

**http://127.0.0.1:8000/#demo**

The demo report uses synthetic data and is not an actual repository
assessment.

------------------------------------------------------------------------

## Understanding the dashboard

  -----------------------------------------------------------------------
  Dashboard section                   What to look for
  ----------------------------------- -----------------------------------
  Authenticity score                  A heuristic summary of
                                      repository-level overlap; inspect
                                      its components

  Evidence confidence                 How much comparison evidence was
                                      available, not statistical
                                      certainty

  Candidate repositories              Repositories ranked by code
                                      similarity; stars and forks do not
                                      affect the similarity score

  File-pair matches                   The most similar shortlisted files
                                      and their component metrics

  Unified diff                        Visible line-level differences
                                      between selected files

  LLM restructuring review            Model-generated interpretation of
                                      observed transformations

  Provenance                          Sampled repository metadata and
                                      activity records

  JSON / PDF export                   Persistent report for later
                                      inspection and sharing
  -----------------------------------------------------------------------

Always inspect the underlying matches and context before drawing
conclusions from a score.

------------------------------------------------------------------------

## API endpoints

The FastAPI application exposes these local endpoints:

  ---------------------------------------------------------------------------------
  Method                  Endpoint                          Purpose
  ----------------------- --------------------------------- -----------------------
  `GET`                   `/`                               Dashboard

  `GET`                   `/api/health`                     Application health and
                                                            version

  `POST`                  `/api/analyze`                    Start analysis for a
                                                            GitHub repository URL

  `GET`                   `/api/jobs/{job_id}`              Retrieve job status and
                                                            progress

  `GET`                   `/api/reports/{report_id}`        Retrieve report JSON

  `GET`                   `/api/reports/{report_id}/json`   Download report JSON

  `GET`                   `/api/reports/{report_id}/pdf`    Generate and download
                                                            report PDF
  ---------------------------------------------------------------------------------

Interactive API documentation is available at:

**http://127.0.0.1:8000/docs**

------------------------------------------------------------------------

## Project structure

``` text
VERITAS/
├── app/
│   ├── main.py                 # FastAPI application and API routes
│   ├── config.py               # Environment-based configuration
│   ├── services/
│   │   ├── analyzer.py         # End-to-end repository analysis
│   │   ├── code.py              # Extraction, lexical features, matching, diffs
│   │   ├── embeddings.py        # MiniLM and GraphCodeBERT loading/inference
│   │   ├── github.py            # GitHub API and candidate discovery
│   │   ├── llm.py               # Ollama / OpenAI-compatible review
│   │   └── scoring.py           # Repository-level heuristic score
│   └── static/
│       ├── index.html
│       ├── app.js
│       ├── style.css
│       └── demo_report.json
├── reports/                     # Generated JSON and PDF reports
├── research/
│   └── METHOD.md                # Scoring and model implementation notes
├── tests/
├── .env.example
├── install.bat
├── install_ml.bat
├── requirements.txt
├── requirements-ml.txt
├── run_veritas.py
├── start.bat
└── README.md
```

------------------------------------------------------------------------

## Performance notes

-   The first ML-enabled run may download model weights and take several
    minutes.
-   Later runs reuse the locally cached model weights.
-   CPU inference is supported but GraphCodeBERT can be slow; a
    compatible CUDA-enabled PyTorch installation may improve throughput.
-   Set `ENABLE_GRAPHCODEBERT=false` to reduce compute requirements.
-   Set `ENABLE_MINILM=false` to disable MiniLM.
-   Set `LLM_PROVIDER=none` to skip LLM reviews.
-   Reduce `MAX_CANDIDATES`, `MAX_FILES_PER_REPO`, or
    `SHORTLIST_PER_FILE` for a lighter run.
-   LLM reviews can take minutes on CPU. `MAX_LLM_REVIEWS` and
    `LLM_TIMEOUT` control the review workload.
-   A missing GitHub token can cause API rate limits and incomplete
    candidate or provenance data.

The shortlist reduces the number of expensive file-pair comparisons, but
its recall has not yet been established on a representative real-world
benchmark.

------------------------------------------------------------------------

## Limitations and responsible use

VERITAS is a research prototype. Its results should be treated as leads
for human review.

1.  **Candidate search is incomplete.** GitHub search can miss relevant
    repositories and is subject to API limits.
2.  **Repository history is sampled.** The application does not perform
    complete commit-history mining or full pull-request patch/diff
    analysis.
3.  **Shallow clones limit history inspection.** The current source
    comparison is not a full historical repository analysis.
4.  **Similarity is not plagiarism probability.** The scoring weights
    and bands are heuristic and not statistically calibrated.
5.  **GraphCodeBERT is not used as a full graph pipeline here.** The
    current implementation mean-pools contextual token representations;
    it does not construct parser-derived data-flow graphs at inference.
6.  **The pre-filter can miss matches.** Only the top
    `SHORTLIST_PER_FILE` candidate files per target file receive full
    comparison.
7.  **Common code can look similar.** Tutorials, coursework, templates,
    standard algorithms, boilerplate, and team projects may produce
    legitimate overlap.
8.  **Cross-language equivalence is not implemented.** Similar
    functionality written in different programming languages is not
    explicitly aligned.
9.  **AI authorship cannot be reliably inferred from source code
    alone.** LLM review explains visible differences; it does not prove
    whether code was generated by AI.
10. **No accuracy claim is made.** A labelled, project-separated
    evaluation is required before reporting precision, recall, F1, or
    false-positive rates for VERITAS.

Use the tool as an aid to investigation, not as the sole basis for
academic, employment, legal, or disciplinary decisions. Respect
repository licences, privacy, and applicable institutional policies.

------------------------------------------------------------------------

## Testing

From the project root with `.venv` activated:

``` powershell
python -m unittest discover -s tests -v
```

The tests cover core scoring behavior, pipeline behavior with mocks, and
shortlist-related synthetic cases. Passing these tests does not
establish real-world plagiarism-detection accuracy.

------------------------------------------------------------------------

## Research references

1.  **Guo, D. et al. (2021).** *GraphCodeBERT: Pre-training Code
    Representations with Data Flow.* ICLR 2021.\
    [arXiv:2009.08366](https://arxiv.org/abs/2009.08366) · [Microsoft
    implementation and clone-detection
    results](https://github.com/microsoft/CodeBERT/tree/master/GraphCodeBERT/clonedetection)

2.  **Feng, Z. et al. (2020).** *CodeBERT: A Pre-Trained Model for
    Programming and Natural Languages.* Findings of EMNLP 2020.\
    [arXiv:2002.08155](https://arxiv.org/abs/2002.08155)

3.  **Reimers, N. & Gurevych, I. (2019).** *Sentence-BERT: Sentence
    Embeddings using Siamese BERT-Networks.* EMNLP-IJCNLP 2019.\
    [arXiv:1908.10084](https://arxiv.org/abs/1908.10084)

4.  **Sonnekalb, T., Gruner, B., Brust, C.-A., & Mäder, P. (2022).**
    *Generalizability of Code Clone Detection on CodeBERT.* ASE 2022.\
    [arXiv:2208.12588](https://arxiv.org/abs/2208.12588) ·
    [DOI:10.1145/3551349.3561165](https://doi.org/10.1145/3551349.3561165)

5.  **Microsoft CodeXGLUE.** *Clone Detection --- POJ-104 benchmark and
    evaluation protocol.*\
    [Benchmark
    repository](https://github.com/microsoft/CodeXGLUE/tree/main/Code-Code/Clone-detection-POJ-104)

### Useful implementation documentation

-   [Hugging Face
    Transformers](https://huggingface.co/docs/transformers)
-   [Sentence Transformers](https://www.sbert.net/)
-   [GitHub REST API](https://docs.github.com/en/rest)
-   [Ollama](https://ollama.com/)
-   [FastAPI](https://fastapi.tiangolo.com/)

------------------------------------------------------------------------

::: {align="center"}
**VERITAS --- Repository evidence, not automated verdicts.**
:::
