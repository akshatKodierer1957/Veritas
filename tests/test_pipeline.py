import os, random, re, time, unittest
from unittest import mock

import numpy as np

from app.services import analyzer, embeddings
from app.services.code import compare, prepare, shortlist

random.seed(7)
STRUCT = ["def", "return", "if", "else", "for", "in", "while", "(", ")", ":", "=", "+", "-", "[", "]", ",", ".", "import",
          "class", "self", "==", "not", "and", "or", "None", "True", "{", "}", "<", ">", "print", "range"]
NAMES = [f"n{i}" for i in range(150)]


def program(n):
    # roughly 55% keywords/punctuation, 45% identifiers - like real source code
    return " ".join(random.choice(STRUCT) if random.random() < .55 else random.choice(NAMES) for _ in range(n))


def rename(code):
    return re.sub(r"\bn(\d+)\b", r"renamed_\1", code)  # rename every identifier


def edit(code, p):
    return " ".join(random.choice(STRUCT + NAMES) if random.random() < p else t for t in code.split())


class ShortlistQuality(unittest.TestCase):
    def test_renamed_and_edited_copies_are_found_among_decoys(self):
        target = {f"t{i}.py": program(600) for i in range(40)}
        cand = {f"d{i}.py": program(600) for i in range(120)}
        for i in range(0, 40, 4):  # 10 renamed + 10%-edited copies hidden among 120 decoys
            cand[f"copy{i}.py"] = edit(rename(target[f"t{i}.py"]), 0.10)
        res = {p["target_file"]: p for p in compare(target, cand)}
        for i in range(0, 40, 4):
            self.assertEqual(res[f"t{i}.py"]["candidate_file"], f"copy{i}.py")

    def test_speed_100x100(self):
        target = {f"t{i}.py": program(2500) for i in range(100)}
        cand = {f"c{i}.py": program(2500) for i in range(100)}
        s = time.time()
        compare(target, cand)
        took = time.time() - s
        print(f"\n100x100 files x 2500 tokens: {took:.1f}s per candidate")
        self.assertLess(took, 60)


class FakeEncoder:
    calls = 0

    def encode(self, texts, **kw):
        FakeEncoder.calls += len(texts)
        out = []
        for t in texts:
            v = np.zeros(8)
            v[len(t) % 8] = 1
            out.append(v)
        return np.array(out)


def write_repo(root, files):
    os.makedirs(root, exist_ok=True)
    for name, text in files.items():
        with open(os.path.join(root, name), "w", encoding="utf-8") as f:
            f.write(text)


class AnalyzeEndToEnd(unittest.TestCase):
    def test_full_pipeline_with_mocks(self):
        code_a = "def add(a, b):\n    total = a + b\n    return total\n" * 5
        code_b = "def mul(a, b):\n    return a * b\n" * 5
        repos = {"https://github.com/o/target": {"a.py": code_a, "b.py": code_b},
                 "https://github.com/x/copy.git": {"z.py": code_a.replace("total", "result")},
                 "https://github.com/y/other.git": {"q.py": "print('unrelated')\n" * 3}}
        def fake_clone(url, dest):
            write_repo(dest, repos[url])
        def fake_meta(o, r):
            return {"full_name": f"{o}/{r}", "html_url": f"https://github.com/{o}/{r}", "clone_url": f"https://github.com/{o}/{r}.git", "created_at": "2024", "pushed_at": "2025", "fork": False}
        cands = [{"full_name": "x/copy"}, {"full_name": "y/other"}, {"full_name": "bad/missing"}]
        calls = []
        def fake_review(p, d):
            calls.append(1)
            return {"status": "unavailable", "message": "no llm"}
        embeddings.mini = FakeEncoder(); FakeEncoder.calls = 0
        with mock.patch.object(analyzer, "metadata", fake_meta), \
             mock.patch.object(analyzer, "history", lambda o, r: {"commits": [{"sha": "1"}]}), \
             mock.patch.object(analyzer, "discover", lambda *a: cands), \
             mock.patch.object(analyzer, "clone", fake_clone), \
             mock.patch.object(analyzer, "review", fake_review), \
             mock.patch.object(analyzer, "preflight", lambda: None), \
             mock.patch.object(embeddings, "load", lambda: {"minilm": "loaded", "graphcodebert": "disabled"}):
            stages = []
            rep = analyzer.analyze("https://github.com/o/target", stages.append)
        embeddings.mini = None
        names = [c["full_name"] for c in rep["candidates"]]
        self.assertEqual(names[0], "x/copy")               # real copy ranks first
        self.assertGreater(rep["candidates"][0]["score"], rep["candidates"][1]["score"] + 20)
        bad = next(c for c in rep["candidates"] if c["full_name"] == "bad/missing")
        self.assertIn("error", bad)                          # failed candidate recorded, run continues
        self.assertTrue(any("downloading" in s for s in stages))
        self.assertIn("minilm_similarity", rep["candidates"][0]["matches"][0]["metrics"])
        # target files embedded once, not once per candidate: 2 target + 1 + 1 candidate files = 4
        self.assertLessEqual(FakeEncoder.calls, 4)
        self.assertEqual(rep["restructuring_window"]["reviews"][0]["llm"]["status"], "unavailable")
        a = rep["assessment"]                                # score is computed by the backend
        self.assertIsInstance(a["authenticity_score"], float)
        self.assertIn(a["band_key"], ("low", "moderate", "high", "duplicate"))
        self.assertIn(a["confidence"], ("Low", "Medium", "High"))
        self.assertEqual(bad["score"], 0)                    # failed candidates still carry score/matches
        self.assertEqual(bad["matches"], [])


class LoadOnce(unittest.TestCase):
    def test_minilm_device_resolved_and_loaded_once(self):
        import sys, types
        seen = []

        class FakeST:
            def __init__(self, name, device=None):
                seen.append(device)
                if device == "auto":  # what the real library does after loading weights
                    raise RuntimeError("Expected one of cpu, cuda ... device type at start of device string: auto")

        fake = types.ModuleType("sentence_transformers"); fake.SentenceTransformer = FakeST
        with mock.patch.dict(sys.modules, {"sentence_transformers": fake}), \
             mock.patch.object(embeddings, "ENABLE_MINILM", True), \
             mock.patch.object(embeddings, "ENABLE_GRAPHCODEBERT", False), \
             mock.patch.object(embeddings, "MODEL_DEVICE", "auto"), \
             mock.patch.object(embeddings, "_tried", set()):
            embeddings.mini = None
            for _ in range(5):  # one call per candidate in the old code
                st = embeddings.load()
        self.assertEqual(st["minilm"], "loaded")
        self.assertEqual(len(seen), 1)            # not reloaded per candidate
        self.assertIn(seen[0], ("cpu", "cuda"))   # never the literal "auto"
        embeddings.mini = None

    def test_failed_load_is_not_retried(self):
        import sys, types
        n = []

        class Boom:
            def __init__(self, *a, **k):
                n.append(1); raise RuntimeError("nope")

        fake = types.ModuleType("sentence_transformers"); fake.SentenceTransformer = Boom
        with mock.patch.dict(sys.modules, {"sentence_transformers": fake}), \
             mock.patch.object(embeddings, "ENABLE_MINILM", True), \
             mock.patch.object(embeddings, "ENABLE_GRAPHCODEBERT", False), \
             mock.patch.object(embeddings, "_tried", set()):
            embeddings.mini = None
            for _ in range(5):
                st = embeddings.load()
        self.assertTrue(st["minilm"].startswith("unavailable"))
        self.assertEqual(len(n), 1)


if __name__ == "__main__":
    unittest.main()
