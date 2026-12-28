import os,stat,tempfile,shutil,uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from app.config import MAX_CANDIDATES,MAX_LLM_REVIEWS,FETCH_WORKERS,SHORTLIST_PER_FILE
from app.services.github import parse_url,metadata,history,discover
from app.services.code import clone,source_files,prepare,shortlist,compare,diff
from app.services import embeddings,scoring
from app.services.llm import review,preflight

def _rm_readonly(func,path,exc):
 # Git marks pack files read-only; on Windows rmtree fails on them unless we clear the flag.
 try:os.chmod(path,stat.S_IWRITE);func(path)
 except OSError:pass

def analyze(url,progress=None):
 say=progress or (lambda m:None)
 owner,repo=parse_url(url);say("Fetching repository metadata");meta=metadata(owner,repo)
 if not meta:raise ValueError("GitHub repository not found or inaccessible.")
 report={"id":uuid.uuid4().hex,"created_at":datetime.now(timezone.utc).isoformat(),"input_url":url,"target":{k:meta.get(k) for k in ["full_name","html_url","description","language","created_at","pushed_at","fork","stargazers_count","forks_count"]}}
 temp=tempfile.mkdtemp(prefix="veritas_")
 try:
  say("Cloning target repository");td=os.path.join(temp,"target");clone(url,td);tf=source_files(td)
  if not tf:raise ValueError("No supported source files found.")
  report["target"]["files_analysed"]=len(tf)
  say("Reading target repository history");report["provenance"]={"target":history(owner,repo)}
  say("Searching GitHub for candidate repositories");candidates=discover(owner,repo,meta,MAX_CANDIDATES)
  say("Loading ML models (first run downloads model weights and can take several minutes)");model_status=embeddings.load()
  embeddings.reset_cache();tfeat=prepare(tf);rank=[];n=len(candidates)

  def fetch(i,entry,c):
   # Network/disk work only (runs in worker threads, several candidates at once).
   o,r=entry["full_name"].split("/",1);cm=metadata(o,r)
   entry.update(created_at=cm.get("created_at"),pushed_at=cm.get("pushed_at"),is_fork=cm.get("fork"),parent=(cm.get("parent") or {}).get("full_name"))
   entry["history"]=history(o,r);cd=os.path.join(temp,"c"+str(i))
   clone(cm.get("clone_url") or f"https://github.com/{entry['full_name']}.git",cd);return source_files(cd)

  with ThreadPoolExecutor(max_workers=FETCH_WORKERS) as ex:
   jobs=[]
   for i,c in enumerate(candidates):
    full=c.get("full_name","");entry={"full_name":full,"url":c.get("html_url"),"description":c.get("description"),"stars":c.get("stargazers_count",0),"forks":c.get("forks_count",0)}
    jobs.append((entry,ex.submit(fetch,i,entry,c)))
   for i,(entry,fut) in enumerate(jobs):
    try:
     say(f"Candidate {i+1}/{n} ({entry['full_name']}): downloading");cf=fut.result()
     if not cf:entry["score"]=0;entry["matches"]=[];rank.append((0,entry,[]));continue
     say(f"Candidate {i+1}/{n} ({entry['full_name']}): comparing {len(cf)} files")
     cfeat=prepare(cf);sl=shortlist(tfeat,cfeat,SHORTLIST_PER_FILE)
     em,_=embeddings.similarities(tf,cf,sl);ps=compare(tf,cf,em,sl,tfeat,cfeat)
     entry["score"]=round(sum(x["metrics"]["combined"] for x in ps[:5])/max(1,len(ps[:5])),2) if ps else 0
     entry["matches"]=[{k:p[k] for k in ["target_file","candidate_file","metrics"]} for p in ps[:10]]
     rank.append((entry["score"],entry,ps))
    except Exception as e:entry["error"]=str(e)[:180];entry.setdefault("score",0);entry.setdefault("matches",[]);rank.append((0,entry,[]))

  rank.sort(key=lambda x:x[0],reverse=True);reviews=[];fails=0;problem="unchecked"
  for sc,e,ps in rank:
   for p in ps[:2]:
    if sc<10 or len(reviews)>=MAX_LLM_REVIEWS:continue
    d=diff(p)
    if fails>=2:llm={"status":"skipped","message":"Skipped: the LLM failed twice in a row (check it is running, or raise LLM_TIMEOUT)."}
    else:
     if problem=="unchecked":say("Checking that the LLM is reachable");problem=preflight()
     if problem:llm={"status":"unavailable","message":problem}  # no point calling a model that is missing/offline
     else:
      say(f"LLM review {len(reviews)+1}/{MAX_LLM_REVIEWS}: {e['full_name']}");llm=review(p,d)
      fails=fails+1 if llm.get("status")=="unavailable" else 0
    reviews.append({"repository":e["full_name"],"repository_url":e.get("url"),"target_file":p["target_file"],"candidate_file":p["candidate_file"],"metrics":p["metrics"],"diff":d,"llm":llm})
  say("Building report")
  report["candidates"]=[x[1] for x in rank]
  report["similarity_window"]={"limit":10,"retrieved":len(candidates),"model_status":model_status,"ranking":"Code similarity only; stars/forks are not part of score."}
  report["restructuring_window"]={"reviews":reviews,"warning":"LLM comparison describes visible code differences. AI authorship cannot reliably be inferred from code text."}
  report["provenance"]["candidates"]=[{"repository":e["full_name"],"created_at":e.get("created_at"),"pushed_at":e.get("pushed_at"),"is_fork":e.get("is_fork"),"parent":e.get("parent"),**{k:e.get("history",{}).get(k,[])[:10] for k in ["commits","pull_requests","contributors","forks","branches","tags"]}} for _,e,_ in rank]
  report["assessment"]={"highest_similarity":max([x[0] for x in rank],default=0),"llm_reviews_completed":sum(x["llm"].get("status")=="completed" for x in reviews),"status":"evidence_review_required",**scoring.assess(report["candidates"],model_status,len(tf))}
  report["limitations"]=["GitHub candidate search is not exhaustive.","History APIs are sampled to ten records; full PR patch and commit diff mining are not implemented.","Embedding scores are not calibrated plagiarism probabilities.","GraphCodeBERT uses pooled contextual token vectors; explicit graph construction is not performed at inference.","For speed, each target file is fully compared against its 3 most similar candidate files (a cheap pre-filter), and files are truncated to 3000 tokens for the sequence comparison.","No validated accuracy percentage is claimed.","AI authorship cannot be proven from code text alone."]
  return report
 finally:shutil.rmtree(temp,onexc=_rm_readonly)
