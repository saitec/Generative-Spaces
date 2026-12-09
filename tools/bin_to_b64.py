"""Pack a binary file as base64 text for static hosts that refuse or re-encode binaries; web/binpng.js and
web/actors_layer.js read it back byte-exact.   usage: bin_to_b64.py <file> [...]  -> <file>.b64.txt"""
import sys, base64
for f in sys.argv[1:]:
    open(f + ".b64.txt", "w").write(base64.b64encode(open(f, "rb").read()).decode()); print(f, "->", f + ".b64.txt")
