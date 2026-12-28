import json, os, subprocess, tempfile, unittest
from app.services.github import parse_url
from app.services.code import lexical, source_files, clone


class CoreTests(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_url("https://github.com/octocat/Hello-World"), ("octocat", "Hello-World"))

    def test_parse_git_suffix(self):
        self.assertEqual(parse_url("https://github.com/a/b.git"), ("a", "b"))

    def test_parse_invalid(self):
        with self.assertRaises(ValueError):
            parse_url("https://example.com/a/b")

    def test_identical(self):
        self.assertGreater(lexical("def f(x): return x+1", "def f(x): return x+1")["lexical_combined"], 99)

    def test_clone_and_scan_local_repo(self):
        with tempfile.TemporaryDirectory() as t:
            src, dst = os.path.join(t, "src"), os.path.join(t, "dst")
            os.makedirs(src)
            with open(os.path.join(src, "a.py"), "w", encoding="utf-8") as f:
                f.write("print('héllo')\n")
            nb = {"cells": [{"cell_type": "code", "source": ["x=1\n", "y=2"]}]}
            with open(os.path.join(src, "n.ipynb"), "w", encoding="utf-8") as f:
                json.dump(nb, f)
            g = ["git", "-c", "user.name=t", "-c", "user.email=t@t"]
            subprocess.run(g + ["init", "-q"], cwd=src, check=True)
            subprocess.run(g + ["add", "."], cwd=src, check=True)
            subprocess.run(g + ["commit", "-qm", "x"], cwd=src, check=True)
            clone("file://" + src.replace("\\", "/") if os.name != "nt" else src, dst)
            files = source_files(dst)
            self.assertEqual(sorted(files), ["a.py", "n.ipynb"])
            self.assertIn("x=1", files["n.ipynb"])

    def test_clone_folder_named_target_is_not_skipped(self):
        # Regression: analyzer clones into ".../target"; "target" is also a skipped build dir.
        with tempfile.TemporaryDirectory() as t:
            d = os.path.join(t, "target")
            os.makedirs(os.path.join(d, "build"))
            for rel in ("main.py", os.path.join("build", "gen.py")):
                with open(os.path.join(d, rel), "w", encoding="utf-8") as f:
                    f.write("x = 1\n")
            self.assertEqual(sorted(source_files(d)), ["main.py"])  # build/ still skipped

    def test_diff_uses_real_newlines(self):
        from app.services.code import diff
        d = diff({"candidate_code": "a\nb\n", "target_code": "a\nc\n", "candidate_file": "x.py", "target_file": "y.py"})
        self.assertIn("\n", d)
        self.assertNotIn("\\n", d)          # no literal backslash-n
        self.assertEqual(d.splitlines()[0], "--- x.py")

    def test_notebook_cells_joined_with_real_newlines(self):
        with tempfile.TemporaryDirectory() as t:
            nb = {"cells": [{"cell_type": "code", "source": ["x=1\n"]}, {"cell_type": "code", "source": ["y=2"]}]}
            with open(os.path.join(t, "n.ipynb"), "w", encoding="utf-8") as f:
                json.dump(nb, f)
            self.assertEqual(source_files(t)["n.ipynb"].splitlines(), ["x=1", "", "y=2"])  # cell 1 ends in \\n, then the join


if __name__ == "__main__":
    unittest.main()
