"""Pack a binary file as base64 text for static hosts that refuse or re-encode binaries; web/b64_fetch.js reads
it back byte-exact (fetch fallback and window.fetchB64).   usage: bin_to_b64.py <file> [...]  -> <file>.b64.txt"""
import sys, base64
for f in sys.argv[1:]:
    open(f + ".b64.txt", "w").write(base64.b64encode(open(f, "rb").read()).decode()); print(f, "->", f + ".b64.txt")
