/**
 * Compact pure-JS RFC 1951 raw DEFLATE (wbits=-15) decompressor fallback
 * for older mobile WebViews lacking DecompressionStream('deflate-raw').
 * Handles all 3 block types: stored (0), fixed Huffman (1), dynamic Huffman (2).
 */
(function (root) {
  const LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LEN_EXT  = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DIST_EXT  = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

  function buildTree(lengths) {
    let maxBits = 0;
    for (let i = 0; i < lengths.length; i++) if (lengths[i] > maxBits) maxBits = lengths[i];
    if (maxBits === 0) return { maxBits: 0, table: new Int32Array(0) };
    const counts = new Int32Array(maxBits + 1);
    for (let i = 0; i < lengths.length; i++) if (lengths[i]) counts[lengths[i]]++;
    const nextCode = new Int32Array(maxBits + 1);
    let code = 0;
    for (let b = 1; b <= maxBits; b++) {
      code = (code + counts[b - 1]) << 1;
      nextCode[b] = code;
    }
    const size = 1 << maxBits;
    const table = new Int32Array(size).fill(-1);
    for (let sym = 0; sym < lengths.length; sym++) {
      const len = lengths[sym];
      if (!len) continue;
      let c = nextCode[len]++;
      // Reverse len bits for LSB-first lookup.
      let rev = 0;
      for (let b = 0; b < len; b++) { rev = (rev << 1) | (c & 1); c >>>= 1; }
      const entry = (sym << 5) | len;
      const step = 1 << len;
      for (let idx = rev; idx < size; idx += step) table[idx] = entry;
    }
    return { maxBits, table };
  }

  const FIXED_LIT = (() => {
    const l = new Uint8Array(288);
    l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
    return buildTree(l);
  })();
  const FIXED_DIST = (() => {
    const d = new Uint8Array(32);
    d.fill(5);
    return buildTree(d);
  })();

  function inflateRaw(input) {
    const data = input instanceof Uint8Array ? input : new Uint8Array(input);
    let pos = 0, bitBuf = 0, bitLen = 0;
    const out = [];

    const ensure = (n) => {
      while (bitLen < n) {
        if (pos >= data.length) break;
        bitBuf |= data[pos++] << bitLen;
        bitLen += 8;
      }
    };
    const readBits = (n) => {
      if (n === 0) return 0;
      ensure(n);
      const val = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitLen -= n;
      return val;
    };
    const decode = (tree) => {
      ensure(tree.maxBits);
      const entry = tree.table[bitBuf & ((1 << tree.maxBits) - 1)];
      if (entry < 0) throw new Error('Invalid deflate Huffman code');
      const len = entry & 31;
      bitBuf >>>= len;
      bitLen -= len;
      return entry >>> 5;
    };

    let bfinal = 0;
    do {
      bfinal = readBits(1);
      const btype = readBits(2);
      if (btype === 0) {
        bitBuf = 0; bitLen = 0;
        if (pos + 4 > data.length) throw new Error('Truncated stored deflate block');
        const len = data[pos] | (data[pos + 1] << 8);
        const nlen = data[pos + 2] | (data[pos + 3] << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen) throw new Error('Invalid stored block length');
        for (let i = 0; i < len; i++) out.push(data[pos++]);
      } else if (btype === 1 || btype === 2) {
        let litTree = FIXED_LIT, distTree = FIXED_DIST;
        if (btype === 2) {
          const hlit = readBits(5) + 257;
          const hdist = readBits(5) + 1;
          const hclen = readBits(4) + 4;
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = readBits(3);
          const clTree = buildTree(clLens);
          const allLens = new Uint8Array(hlit + hdist);
          let idx = 0;
          while (idx < allLens.length) {
            const sym = decode(clTree);
            if (sym < 16) {
              allLens[idx++] = sym;
            } else if (sym === 16) {
              const rep = readBits(2) + 3;
              const prev = allLens[idx - 1];
              for (let r = 0; r < rep; r++) allLens[idx++] = prev;
            } else if (sym === 17) {
              const rep = readBits(3) + 3;
              idx += rep;
            } else if (sym === 18) {
              const rep = readBits(7) + 11;
              idx += rep;
            }
          }
          litTree = buildTree(allLens.subarray(0, hlit));
          distTree = buildTree(allLens.subarray(hlit));
        }
        while (true) {
          const sym = decode(litTree);
          if (sym < 256) {
            out.push(sym);
          } else if (sym === 256) {
            break;
          } else {
            const li = sym - 257;
            const length = LEN_BASE[li] + readBits(LEN_EXT[li]);
            const di = decode(distTree);
            const dist = DIST_BASE[di] + readBits(DIST_EXT[di]);
            const start = out.length - dist;
            if (start < 0) throw new Error('Invalid deflate back-reference');
            for (let i = 0; i < length; i++) out.push(out[start + i]);
          }
        }
      } else {
        throw new Error('Invalid deflate block type');
      }
    } while (!bfinal);

    return new Uint8Array(out);
  }

  root.__PencilInflateRaw = inflateRaw;
  if (typeof module !== 'undefined' && module.exports) module.exports = { inflateRaw };
})(typeof globalThis !== 'undefined' ? globalThis : this);
