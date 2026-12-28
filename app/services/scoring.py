"""Authenticity score: a transparent heuristic index (NOT a verdict).

overlap_index = 0.5*top1 + 0.2*top3 + 0.3*peak      (all 0-100)
  top1 = similarity score of the most similar candidate repository
  top3 = mean similarity score of the three most similar candidates
  peak = strongest single file-pair match found in any candidate
authenticity  = 100 - overlap_index

The weights reward catching a strongly copied repository (top1) and a single
heavily copied file (peak) while still reflecting broader overlap (top3).
"""
WEIGHTS={"top1":.5,"top3":.2,"peak":.3}
BANDS=[(70,"low","Low overlap"),(45,"moderate","Moderate overlap"),(20,"high","High overlap"),(0,"duplicate","Near-duplicate")]

def band(score):
 for floor,key,label in BANDS:
  if score>=floor:return key,label
 return "duplicate","Near-duplicate"

def assess(candidates,model_status,files_analysed):
 ok=[c for c in candidates if not c.get("error") and c.get("matches")]
 loaded=[k for k in ("minilm","graphcodebert") if str((model_status or {}).get(k,"")).startswith("loaded")]
 pts=0;why=[]
 n=len(ok);pts+=(n>=3)+(n>=6);why.append(f"{n} candidate repositor{'y' if n==1 else 'ies'} compared successfully")
 pts+=len(loaded);why.append(("Embedding models used: "+", ".join(loaded)) if loaded else "No embedding models loaded (lexical comparison only)")
 pts+=files_analysed>=5;why.append(f"{files_analysed} source file(s) analysed in the target")
 conf="High" if pts>=4 else "Medium" if pts>=2 else "Low"
 if not ok:
  return {"authenticity_score":None,"overlap_index":None,"band_key":"unknown","band":"Insufficient evidence","components":{},"weights":WEIGHTS,"confidence":"Low","confidence_reasons":why,"score_version":1}
 scores=sorted((c.get("score",0) for c in ok),reverse=True)
 top1=scores[0];top3=sum(scores[:3])/len(scores[:3])
 peak=max(m["metrics"]["combined"] for c in ok for m in c["matches"])
 overlap=WEIGHTS["top1"]*top1+WEIGHTS["top3"]*top3+WEIGHTS["peak"]*peak
 score=round(max(0,min(100,100-overlap)),1);key,label=band(score)
 return {"authenticity_score":score,"overlap_index":round(overlap,1),"band_key":key,"band":label,"components":{"top1":round(top1,1),"top3":round(top3,1),"peak":round(peak,1)},"weights":WEIGHTS,"confidence":conf,"confidence_reasons":why,"score_version":1}
