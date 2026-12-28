import requests,json
from app.config import *
SYS='You are a cautious code transformation analyst. Return JSON with summary, dimensions (naming, structural, semantic, style, control_flow, data_flow; each finding,evidence,interpretation,confidence), logic_preservation, alternative_explanations, confidence, limitations. Do not infer AI authorship.'
def _err(e):
 # raise_for_status() only says "404 Not Found"; Ollama/OpenAI put the real reason in the response body.
 r=getattr(e,"response",None)
 if r is None:return str(e)[:200]
 try:
  d=r.json();m=d.get("error",d) if isinstance(d,dict) else d
  if isinstance(m,dict):m=m.get("message",m)
 except ValueError:m=r.text
 return f"HTTP {r.status_code}: {str(m).strip()[:200]}"
def preflight():
 """None if the LLM looks usable, otherwise a plain-English problem (checked once per analysis)."""
 if LLM_PROVIDER=="ollama":
  base=OLLAMA_BASE_URL.rstrip("/")
  try:
   r=requests.get(base+"/api/tags",timeout=5);r.raise_for_status();names=[m.get("name","") for m in r.json().get("models",[])]
  except requests.ConnectionError:return f"Ollama is not reachable at {OLLAMA_BASE_URL}. Start Ollama, or set LLM_PROVIDER=none in .env to skip LLM reviews."
  except Exception:return None  # cannot verify (old Ollama?) - let the real call decide
  want=OLLAMA_MODEL if ":" in OLLAMA_MODEL else OLLAMA_MODEL+":latest"
  if want not in names:return f"Ollama model '{OLLAMA_MODEL}' is not installed. Run: ollama pull {OLLAMA_MODEL}   (installed: {', '.join(names) or 'none'}). Or set OLLAMA_MODEL in .env to one of those."
 elif LLM_PROVIDER=="openai_compatible" and not LLM_API_KEY:return "Set LLM_API_KEY in .env"
 return None
def review(pair,diff):
 prompt=f"Compare these two code excerpts. Metrics: {json.dumps(pair['metrics'])}\nDiff:\n{diff[:6000]}\nCandidate:\n{pair['candidate_code'][:6000]}\nTarget:\n{pair['target_code'][:6000]}\nExplain observable transformations, not authorship."
 try:
  if LLM_PROVIDER=="ollama":
   r=requests.post(OLLAMA_BASE_URL.rstrip("/")+"/api/chat",json={"model":OLLAMA_MODEL,"stream":False,"format":"json","messages":[{"role":"system","content":SYS},{"role":"user","content":prompt}]},timeout=LLM_TIMEOUT);r.raise_for_status();raw=r.json()["message"]["content"]
  elif LLM_PROVIDER=="openai_compatible":
   if not LLM_API_KEY:return {"status":"not_configured","message":"Set LLM_API_KEY in .env"}
   r=requests.post(LLM_BASE_URL.rstrip("/")+"/chat/completions",headers={"Authorization":"Bearer "+LLM_API_KEY},json={"model":LLM_MODEL,"response_format":{"type":"json_object"},"messages":[{"role":"system","content":SYS},{"role":"user","content":prompt}]},timeout=LLM_TIMEOUT);r.raise_for_status();raw=r.json()["choices"][0]["message"]["content"]
  else:return {"status":"not_configured"}
  d=json.loads(raw);d["status"]="completed";return d
 except Exception as e:return {"status":"unavailable","message":_err(e)}
