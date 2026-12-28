# VERITAS scoring and model notes

With both encoders enabled, the current heuristic blend is 45% lexical, 35% GraphCodeBERT and 20% MiniLM. The lexical component combines token sequence (35%), normalized token sequence (50%) and identifier overlap (15%). These are heuristic weights, not calibrated probabilities.

GraphCodeBERT was pretrained with data-flow objectives, but this application uses mean-pooled contextual token representations. It does not construct parser-derived graph nodes/edges at inference time. MiniLM is a general sentence embedding model, not a dedicated source-code plagiarism classifier.

The LLM pair review explains observable differences and is fallible. It cannot reliably identify AI authorship.

Recommended evaluation: create a labelled corpus including tutorials, common assignments, team projects, forks, generated code, renamed/refactored copies and independently written implementations. Split by repository/project to prevent leakage; report precision, recall, F1, false-positive rate and confidence intervals on held-out projects.

Speed pre-filter: before the expensive comparison, each target file is paired with its top 3 candidate files ranked by a cheap score (50% structure-only token 6-grams with identifiers abstracted, 30% raw token 4-grams, 20% identifier overlap). Only those pairs get sequence-matching and embedding scores. Sequence matching uses the first 3000 tokens of each file. Both limits are configurable in `.env`.

Authenticity score: overlap_index = 0.5 x top1 + 0.2 x top3 + 0.3 x peak, where top1 is the highest candidate similarity score, top3 the mean of the three highest, and peak the strongest single file-pair combined score; authenticity = 100 - overlap_index (0-100). Bands: >= 70 low overlap, 45-70 moderate, 20-45 high, < 20 near-duplicate. Unrelated code usually shows 15-30% overlap because of shared boilerplate. The weights and band edges are judgement-based, not statistically calibrated. Evidence confidence (Low/Medium/High) counts comparable candidates (3+, 6+), embedding models loaded (up to 2) and target size (5+ files); it describes how much evidence supports the number, not how likely it is to be right. With no comparable candidate no score is produced.
