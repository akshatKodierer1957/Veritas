import json,os,re,subprocess,difflib
from pathlib import Path
from app.config import MAX_FILES,MAX_FILE_BYTES,MAX_TOTAL_BYTES,MAX_LEX_TOKENS,SHORTLIST_PER_FILE
EXT={".py":"Python",".ipynb":"Notebook",".java":"Java",".c":"C",".h":"C/C++",".cpp":"C++",".cc":"C++",".hpp":"C++",".js":"JavaScript",".jsx":"JavaScript"}
SKIP={".git","node_modules",".venv","venv","dist","build","target","vendor","__pycache__"}
def clone(url,dest):
 env={**os.environ,"GIT_TERMINAL_PROMPT":"0"}  # never hang on a credential prompt
 try:
  subprocess.run(["git","-c","core.longpaths=true","clone","--depth","1","--quiet",url,dest],capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=150,check=True,env=env)
 except FileNotFoundError:raise RuntimeError("git was not found. Install Git for Windows and reopen the terminal.") from None
 except subprocess.CalledProcessError as e:raise RuntimeError("git clone failed: "+(e.stderr or "").strip()[-160:]) from None
def source_files(folder):
 out={};total=0
 for p in Path(folder).rglob("*"):
  if not p.is_file() or any(x in SKIP for x in p.relative_to(folder).parts) or p.suffix.lower() not in EXT:continue  # relative: the clone folder itself may be named "target"
  try:
   if p.stat().st_size>MAX_FILE_BYTES:continue
   s=p.read_text(encoding="utf-8",errors="ignore")
   if p.suffix.lower()==".ipynb":
    nb=json.loads(s);s="\n".join("".join(c.get("source",[])) if isinstance(c.get("source"),list) else c.get("source","") for c in nb.get("cells",[]) if c.get("cell_type")=="code")
   if s.strip():out[str(p.relative_to(folder)).replace("\\","/")]=s;total+=len(s.encode())
   if len(out)>=MAX_FILES or total>=MAX_TOTAL_BYTES:break
  except Exception:pass
 return out
def toks(s):return re.findall(r"[A-Za-z_][A-Za-z0-9_]*|\d+|==|!=|<=|>=|->|&&|\|\||\S",s)
def norm(s):
 s=re.sub(r"""([\'"]).*?\1"""," STRING ",s);s=re.sub(r"\b\d+\b"," NUM ",s)
 return " ".join(toks(s))
KW=set("abstract and as assert async await boolean break byte case catch char class const continue def default del do double elif else enum except extends final finally float for from function global goto if implements import in instanceof int interface is lambda let long native new nonlocal not or package pass private protected public raise register return short signed sizeof static struct super switch synchronized template this throw throws try typedef typeof union unsigned using var virtual void volatile while with yield True False None null true false self".split())|{"STRING","NUM"}
def features(s):
 # Tokenise ONCE per file (the old code re-tokenised both files for every pair).
 x=toks(s)[:MAX_LEX_TOKENS];nx=norm(s).split()[:MAX_LEX_TOKENS]
 ids=set(re.findall(r"\b[A-Za-z_]\w*\b",s))
 sh={hash(tuple(nx[i:i+4])) for i in range(max(1,len(nx)-3))}
 # Structure-only stream: every non-keyword identifier becomes ID, so renamed copies still match.
 ab=[t if t in KW or not (t[0].isalpha() or t[0]=="_") else "ID" for t in nx]
 st={hash(tuple(ab[i:i+6])) for i in range(max(1,len(ab)-5))}
 return {"t":x,"n":nx,"i":ids,"s":sh,"a":st}
def prepare(files):return {p:features(s) for p,s in files.items()}
def lexical_f(fa,fb):
 x,y,nx,ny=fa["t"],fb["t"],fa["n"],fb["n"]
 seq=difflib.SequenceMatcher(None,x,y,autojunk=False).ratio() if x and y else 0
 normalized=difflib.SequenceMatcher(None,nx,ny,autojunk=False).ratio() if nx and ny else 0
 ia,ib=fa["i"],fb["i"];ident=len(ia&ib)/max(1,len(ia|ib))
 return {"token_sequence":round(seq*100,2),"normalized_logic":round(normalized*100,2),"identifier_overlap":round(ident*100,2),"lexical_combined":round((.35*seq+.5*normalized+.15*ident)*100,2)}
def lexical(a,b):return lexical_f(features(a),features(b))
def _pre(fa,fb):
 # Cheap similarity (set maths only) used to pick which file pairs deserve the expensive comparison.
 a,b=fa["s"],fb["s"];i=len(a&b);sh=i/max(1,len(a)+len(b)-i)
 a,b=fa["a"],fb["a"];i=len(a&b);stc=i/max(1,len(a)+len(b)-i)
 ia,ib=fa["i"],fb["i"];j=len(ia&ib);idn=j/max(1,len(ia)+len(ib)-j)
 return .5*stc+.3*sh+.2*idn
def shortlist(tfeat,cfeat,k):
 out={}
 for tp,ft in tfeat.items():
  sc=sorted(((_pre(ft,fc),cp) for cp,fc in cfeat.items()),reverse=True);out[tp]=[cp for _,cp in sc[:k]]
 return out
def compare(target,candidate,embeds=None,pairs=None,tfeat=None,cfeat=None):
 embeds=embeds or {};tfeat=tfeat or prepare(target);cfeat=cfeat or prepare(candidate)
 pairs=pairs or shortlist(tfeat,cfeat,SHORTLIST_PER_FILE);results=[]
 for tp,tc in target.items():
  best=None
  for cp in pairs.get(tp,[]):
   cc=candidate[cp];m=lexical_f(tfeat[tp],cfeat[cp]);m.update(embeds.get((tp,cp),{}))
   if "minilm_similarity" in m and "graphcodebert_similarity" in m:m["combined"]=.45*m["lexical_combined"]+.35*m["graphcodebert_similarity"]+.20*m["minilm_similarity"]
   elif "minilm_similarity" in m:m["combined"]=.75*m["lexical_combined"]+.25*m["minilm_similarity"]
   elif "graphcodebert_similarity" in m:m["combined"]=.65*m["lexical_combined"]+.35*m["graphcodebert_similarity"]
   else:m["combined"]=m["lexical_combined"]
   m["combined"]=round(m["combined"],2)
   if best is None or m["combined"]>best["metrics"]["combined"]:best={"target_file":tp,"candidate_file":cp,"target_code":tc,"candidate_code":cc,"metrics":m}
  if best:results.append(best)
 return sorted(results,key=lambda p:p["metrics"]["combined"],reverse=True)
def diff(p):
 return "\n".join(list(difflib.unified_diff(p["candidate_code"].splitlines(),p["target_code"].splitlines(),fromfile=p["candidate_file"],tofile=p["target_file"],lineterm=""))[:100])
