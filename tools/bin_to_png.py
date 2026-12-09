"""Pack any binary file into an opaque RGB PNG (first 4 bytes = little-endian length) for static hosts that refuse raw
binaries. web/binpng.js unpacks it transparently.   usage: bin_to_png.py <file> [<file> ...]  -> <file>.png"""
import sys, struct
import numpy as np, cv2
for f in sys.argv[1:]:
    b = open(f, 'rb').read(); data = struct.pack('<I', len(b)) + b
    w = 2048; n = -(-len(data) // 3); h = -(-n // w)
    a = np.zeros(w * h * 3, np.uint8); a[:len(data)] = np.frombuffer(data, np.uint8)
    img = a.reshape(h, w, 3)[..., ::-1]
    cv2.imwrite(f + '.png', img, [cv2.IMWRITE_PNG_COMPRESSION, 9]); print(f, len(b), '->', f + '.png')
