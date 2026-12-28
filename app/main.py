import os,re,json,uuid,time
from xml.sax.saxutils import escape as esc
from fastapi import FastAPI,HTTPException,BackgroundTasks
from fastapi.responses import HTMLResponse,FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer
from reportlab.lib.styles import getSampleStyleSheet
from app.config import REPORTS
from app.services.analyzer import analyze

STATIC=os.path.join(os.path.dirname(__file__),"static")
app=FastAPI(title="VERITAS Local",version="1.3")
app.mount("/static",StaticFiles(directory=STATIC),name="static")
JOBS={}
HEX=re.compile(r"^[0-9a-f]{32}$")

def rpath(rid):
 # Only 32-hex ids are accepted, so a crafted id can never point outside reports/ (incl. ..\ on Windows).
 if not HEX.fullmatch(rid):raise HTTPException(404,"Report not found")
 p=os.path.join(REPORTS,rid+".json")
 if not os.path.isfile(p):raise HTTPException(404,"Report not found")
 return p
def readjson(p):
 with open(p,encoding="utf-8") as f:return json.load(f)

class Input(BaseModel):repository_url:str

def worker(jid,url):
 t0=time.time();JOBS[jid].update(status="running",started=t0,stage="Starting")
 def say(m):JOBS[jid]["stage"]=m;print(f"[VERITAS {time.time()-t0:6.0f}s] {m}",flush=True)
 try:
  r=analyze(url,say)
  with open(os.path.join(REPORTS,r["id"]+".json"),"w",encoding="utf-8") as f:json.dump(r,f,indent=2,ensure_ascii=False)
  JOBS[jid].update(status="completed",report_id=r["id"],elapsed_s=round(time.time()-t0))
 except Exception as e:
  print("[VERITAS] analysis failed:",e,flush=True);JOBS[jid].update(status="failed",error=str(e))

@app.get("/",response_class=HTMLResponse)
def home():
 with open(os.path.join(STATIC,"index.html"),encoding="utf-8") as f:return f.read()
@app.get("/api/health")
def health():return {"status":"ok","version":"1.3"}
@app.post("/api/analyze")
def start(req:Input,bg:BackgroundTasks):
 if "github.com/" not in req.repository_url:raise HTTPException(400,"Enter a GitHub URL")
 jid=uuid.uuid4().hex;JOBS[jid]={"status":"queued"};bg.add_task(worker,jid,req.repository_url);return {"job_id":jid}
@app.get("/api/jobs/{jid}")
def job(jid):
 if jid not in JOBS:raise HTTPException(404,"Job not found")
 j=dict(JOBS[jid])
 if j.get("status")=="running" and "started" in j:j["elapsed_s"]=round(time.time()-j["started"])
 return j
@app.get("/api/reports/{rid}")
def report(rid):return readjson(rpath(rid))
@app.get("/api/reports/{rid}/json")
def jsonfile(rid):return FileResponse(rpath(rid),filename="VERITAS_"+rid+".json")
@app.get("/api/reports/{rid}/pdf")
def pdffile(rid):
 r=readjson(rpath(rid));out=os.path.join(REPORTS,rid+".pdf");s=getSampleStyleSheet()
 P=lambda t,st="BodyText":Paragraph(esc(str(t)),s[st])  # reportlab parses XML, so escape &,<,>
 a=r.get("assessment",{})
 story=[P("VERITAS - Repository Evidence Report","Title"),Spacer(1,12),P("Repository: "+str(r["target"].get("full_name")),"Heading2")]
 if a.get("authenticity_score") is not None:
  story.append(P(f"Authenticity score: {a['authenticity_score']}/100 ({a.get('band')}); evidence confidence: {a.get('confidence')}. A heuristic index for human review, not a verdict."))
 story.append(P("Similarity candidates","Heading2"))
 for c in r["candidates"]:story.append(P(f"{c['full_name']} - {c.get('score',0)}% similarity"))
 story.append(P("LLM restructuring reviews","Heading2"))
 for x in r["restructuring_window"]["reviews"]:story.append(P(f"{x['repository']} | {x['candidate_file']} -> {x['target_file']}: {x['llm'].get('summary',x['llm'].get('message','LLM unavailable'))}"))
 story.append(P("Limitations","Heading2"))
 for x in r["limitations"]:story.append(P("- "+x))
 SimpleDocTemplate(out,pagesize=A4).build(story)
 return FileResponse(out,filename="VERITAS_"+rid+".pdf",media_type="application/pdf")
