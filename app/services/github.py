import re,requests
from app.config import GITHUB_TOKEN
API="https://api.github.com"
def headers():
 h={"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"}
 if GITHUB_TOKEN:h["Authorization"]="Bearer "+GITHUB_TOKEN
 return h
def get(path,params=None):
 r=requests.get(API+path,headers=headers(),params=params,timeout=30)
 if r.status_code==404:return None
 r.raise_for_status();return r.json()
def parse_url(url):
 m=re.match(r"^https?://github\.com/([^/]+)/([^/#?]+)",url.strip())
 if not m: raise ValueError("Enter a valid public GitHub repository URL.")
 return m.group(1),m.group(2).removesuffix(".git")
def metadata(o,r):return get(f"/repos/{o}/{r}") or {}
def history(o,r):
 out={}
 for k,path,params in [("commits","commits",{"per_page":10}),("pull_requests","pulls",{"per_page":10,"state":"all"}),("contributors","contributors",{"per_page":10}),("forks","forks",{"per_page":10}),("branches","branches",{"per_page":10}),("tags","tags",{"per_page":10})]:
  try:
   x=get(f"/repos/{o}/{r}/{path}",params);out[k]=x if isinstance(x,list) else []
  except Exception as e:out[k]=[];out[k+"_error"]=str(e)[:160]
 return out
def discover(owner,repo,meta,limit=10):
 terms=[f'"{(meta.get("name") or repo).replace("-"," ")}" in:name,description']
 if meta.get("language"):terms.append(f'{meta["language"]} {repo} in:name,description')
 if meta.get("description"):terms.append(f'"{meta["description"][:50]}" in:description')
 found={}
 for q in terms:
  try:
   data=get("/search/repositories",{"q":q+" fork:false","per_page":50,"sort":"best-match"})
   for x in (data or {}).get("items",[]):
    full=x.get("full_name","")
    if full and full.lower()!=f"{owner}/{repo}".lower():found[full]=x
  except Exception:pass
 return sorted(found.values(),key=lambda x:x.get("stargazers_count",0),reverse=True)[:limit]
