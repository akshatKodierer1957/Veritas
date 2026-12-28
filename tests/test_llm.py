import unittest
from unittest import mock

import requests

from app.services import llm


def resp(status, body):
    r = requests.Response()
    r.status_code = status
    r._content = body.encode()
    return r


class LlmDiagnostics(unittest.TestCase):
    def test_error_shows_ollama_reason_not_just_404(self):
        r = resp(404, '{"error":"model \'qwen2.5-coder:7b\' not found, try pulling it first"}')
        msg = llm._err(requests.HTTPError("404 Client Error", response=r))
        self.assertIn("404", msg)
        self.assertIn("try pulling it first", msg)

    def test_error_without_response_falls_back_to_text(self):
        self.assertIn("boom", llm._err(RuntimeError("boom")))

    def _tags(self, names):
        return resp(200, '{"models":[%s]}' % ",".join('{"name":"%s"}' % n for n in names))

    def test_preflight_reports_missing_model_with_pull_command(self):
        with mock.patch.object(llm, "LLM_PROVIDER", "ollama"), mock.patch.object(llm, "OLLAMA_MODEL", "qwen2.5-coder:7b"), \
             mock.patch.object(llm.requests, "get", return_value=self._tags(["llama3:8b"])):
            p = llm.preflight()
        self.assertIn("ollama pull qwen2.5-coder:7b", p)
        self.assertIn("llama3:8b", p)  # tells the user what IS installed

    def test_preflight_ok_when_model_installed(self):
        with mock.patch.object(llm, "LLM_PROVIDER", "ollama"), mock.patch.object(llm, "OLLAMA_MODEL", "qwen2.5-coder:7b"), \
             mock.patch.object(llm.requests, "get", return_value=self._tags(["qwen2.5-coder:7b"])):
            self.assertIsNone(llm.preflight())

    def test_preflight_untagged_name_means_latest(self):
        with mock.patch.object(llm, "LLM_PROVIDER", "ollama"), mock.patch.object(llm, "OLLAMA_MODEL", "mistral"), \
             mock.patch.object(llm.requests, "get", return_value=self._tags(["mistral:latest"])):
            self.assertIsNone(llm.preflight())

    def test_preflight_ollama_down(self):
        with mock.patch.object(llm, "LLM_PROVIDER", "ollama"), \
             mock.patch.object(llm.requests, "get", side_effect=requests.ConnectionError("refused")):
            self.assertIn("not reachable", llm.preflight())

    def test_review_surfaces_server_message(self):
        r = resp(404, '{"error":"model \'x\' not found"}')
        with mock.patch.object(llm, "LLM_PROVIDER", "ollama"), \
             mock.patch.object(llm.requests, "post", return_value=r):
            out = llm.review({"metrics": {}, "candidate_code": "", "target_code": ""}, "")
        self.assertEqual(out["status"], "unavailable")
        self.assertIn("not found", out["message"])


if __name__ == "__main__":
    unittest.main()
