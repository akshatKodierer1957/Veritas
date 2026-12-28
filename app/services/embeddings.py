import hashlib,threading,numpy as np
from app.config import *
lock=threading.Lock();mini=None;graph=None;status={"minilm":"not_loaded","graphcodebert":"not_loaded"}
_tried=set()
def _device():
 # "auto" is not a real torch device name (SentenceTransformer fails on it AFTER loading weights).
 if MODEL_DEVICE!="auto":return MODEL_DEVICE
 try:
  import torch;return "cuda" if torch.cuda.is_available() else "cpu"
 except Exception:return "cpu"
def load():
 # Each model is attempted at most once per server run; a failure is remembered, not retried per candidate.
 global mini,graph
 with lock:
  dev=_device()
  if not ENABLE_MINILM:status["minilm"]="disabled"
  elif "minilm" not in _tried:
   _tried.add("minilm")
   try:
    from sentence_transformers import SentenceTransformer
    mini=SentenceTransformer(MINILM_MODEL,device=dev);status["minilm"]="loaded"
   except Exception as e:
    status["minilm"]="unavailable: "+str(e)[:180];print("[VERITAS] MiniLM unavailable:",e,flush=True)
  if not ENABLE_GRAPHCODEBERT:status["graphcodebert"]="disabled"
  elif "graph" not in _tried:
   _tried.add("graph")
   try:
    import torch
    from transformers import AutoTokenizer,AutoModel
    tok=AutoTokenizer.from_pretrained(GRAPHCODEBERT_MODEL);model=AutoModel.from_pretrained(GRAPHCODEBERT_MODEL).to(dev);model.eval()
    graph=(tok,model,torch,dev);status["graphcodebert"]="loaded"
   except Exception as e:
    status["graphcodebert"]="unavailable: "+str(e)[:180];print("[VERITAS] GraphCodeBERT unavailable:",e,flush=True)
 return dict(status)
def gvec(code):
 tok,model,torch,dev=graph
 batch=tok(code[:16000],return_tensors="pt",truncation=True,max_length=MODEL_MAX_LENGTH,padding=True);batch={k:v.to(dev) for k,v in batch.items()}
 with torch.no_grad():
  h=model(**batch).last_hidden_state;mask=batch["attention_mask"].unsqueeze(-1);v=(h*mask).sum(1)/mask.sum(1).clamp(min=1)
 return v[0].cpu().numpy()
def cosine(a,b):
 d=float(np.linalg.norm(a)*np.linalg.norm(b));return float(np.dot(a,b)/d) if d else 0
_mc={};_gc={}
def reset_cache():_mc.clear();_gc.clear()
def _key(s,n):return hashlib.sha1(s[:n].encode("utf-8","ignore")).hexdigest()
def _vectors(files,cache,n,encode):
 # Embed each distinct file once per analysis (target files used to be re-embedded for every candidate).
 keys={k:_key(v,n) for k,v in files.items()};todo={}
 for k,key in keys.items():
  if key not in cache:todo.setdefault(key,k)
 if todo:
  for key,v in zip(todo,encode([files[k] for k in todo.values()])):cache[key]=v
 return {k:cache[key] for k,key in keys.items()}
def _mini_encode(texts):return mini.encode([t[:10000] for t in texts],normalize_embeddings=True,show_progress_bar=False)
def _graph_encode(texts):return [gvec(t) for t in texts]
def similarities(target,candidate,pairs=None):
 st=load();out={}
 if pairs is None:pairs={t:list(candidate) for t in target}
 tk=[t for t in pairs if pairs[t]];ck=sorted({c for t in tk for c in pairs[t]})
 if not tk:return out,st
 ts={k:target[k] for k in tk};cs={k:candidate[k] for k in ck}
 if st["minilm"]=="loaded":
  a=_vectors(ts,_mc,10000,_mini_encode);b=_vectors(cs,_mc,10000,_mini_encode)
  for x in tk:
   for y in pairs[x]:out.setdefault((x,y),{})["minilm_similarity"]=round(max(0,float(np.dot(a[x],b[y])))*100,2)
 if st["graphcodebert"]=="loaded":
  a=_vectors(ts,_gc,16000,_graph_encode);b=_vectors(cs,_gc,16000,_graph_encode)
  for x in tk:
   for y in pairs[x]:out.setdefault((x,y),{})["graphcodebert_similarity"]=round(max(0,cosine(a[x],b[y]))*100,2)
 return out,st
