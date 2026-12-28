import sys
import uvicorn

if sys.version_info < (3, 10):
    sys.exit("VERITAS requires Python 3.10 or newer (3.14 recommended).")

if __name__ == "__main__":
    uvicorn.run("app.main:app", host="127.0.0.1", port=8000)
