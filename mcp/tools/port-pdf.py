#!/usr/bin/env python3
"""Regenerate mcp/lib/pdf.js from the app's generateQuotePDF / generateJobSheet in index.html.
Run from the repo root after changing the app's PDF layout:  python3 mcp/tools/port-pdf.py"""
import re, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
s = (root / 'index.html').read_text()
def grab(start, end_marker):
    i = s.index(start); j = s.index(end_marker, i); return s[i:j]
def conv(src, name, save_pat):
    src = src.replace(src.split('{', 1)[0] + '{', 'export async function ' + name + '(quote){', 1)
    for a in ["  if(document.getElementById('builder-screen').classList.contains('active'))await saveQuote();\n",
              "  const quote=currentQuote;if(!quote)return;\n", "  showLoading(true);\n", "const{jsPDF}=window.jspdf;"]:
        assert a in src, (name, a); src = src.replace(a, '', 1)
    m = re.search(save_pat, src); assert m, (name, 'save')
    src = src[:m.start()] + "return Buffer.from(pdf.output('arraybuffer'));" + src[m.end():]
    m = re.search(r"\}catch\(e\)\{toast\([^;]*\);console\.error\(e\);\}showLoading\(false\);\n\}\s*$", src); assert m, (name, 'catch')
    return (src[:m.start()] + "}catch(e){throw e;}\n}\n").strip()
qq = conv(grab('async function generateQuotePDF(){', '\n// PDF - JOB SHEET'), 'quotePdf', r"pdf\.save\([^;]*\);toast\('PDF downloaded'\);")
jj = conv(grab('async function generateJobSheet(){', '\n// WHATSAPP'), 'jobSheetPdf', r"pdf\.save\([^;]*\);toast\('Job Sheet downloaded'\);")
pf = grab('function pdfFmt(n){', '\nfunction todayStr').strip()
header = '''// Quote and job-sheet PDFs — GENERATED from index.html (generateQuotePDF / generateJobSheet)
// by mcp/tools/port-pdf.py: only the browser bits change (no DOM, returns a Buffer instead of
// downloading). Do not edit by hand: change the app, then re-run the script.
import { jsPDF } from 'jspdf';
import { formatDate } from './calc.js';

''' + pf + '''
function imgFormat(d){return /^data:image\\/png/i.test(d)?'PNG':'JPEG';}
function isPendingPhoto(p){return typeof p==='string'&&p.startsWith('data:');}
// Download a photo (Firebase Storage URL) as a data URL; null if it can't be fetched
async function photoData(url){
  if(isPendingPhoto(url))return url;
  try{const r=await fetch(url);if(!r.ok)return null;const type=(r.headers.get('content-type')||'image/jpeg').split(';')[0];
    return 'data:'+type+';base64,'+Buffer.from(await r.arrayBuffer()).toString('base64');}catch(e){return null;}
}
async function preloadPhotos(quote,perItem){
  const urls=[...new Set((quote.items||[]).flatMap(it=>(it.photos||[]).slice(0,perItem)))];
  const out={};await Promise.all(urls.map(async u=>{out[u]=await photoData(u);}));return out;
}

'''
(root / 'mcp/lib/pdf.js').write_text(header + qq + '\n\n' + jj + '\n')
print('mcp/lib/pdf.js regenerated')
