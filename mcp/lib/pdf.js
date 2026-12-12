// Quote and job-sheet PDFs — GENERATED from index.html (generateQuotePDF / generateJobSheet)
// by a one-off port: only the browser bits were changed (no DOM, returns a Buffer instead of
// downloading). If the app's PDF layout changes, port it again so the two stay identical.
import { jsPDF } from 'jspdf';
import { formatDate } from './calc.js';

function pdfFmt(n){
  // Use simple formatting for PDF — jsPDF helvetica can't handle en-IN locale chars
  const num=Number(n);
  const formatted=num.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  return 'Rs.'+formatted;
}
function imgFormat(d){return /^data:image\/png/i.test(d)?'PNG':'JPEG';}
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

export async function quotePdf(quote){
  try{
    const pdf=new jsPDF({unit:'mm',format:'a4'});const W=210,M=14;let y=0;
    const photoMap=await preloadPhotos(quote,3);
    // Header
    pdf.setFillColor(26,18,9);pdf.rect(0,0,W,30,'F');
    pdf.setTextColor(201,168,76);pdf.setFont('helvetica','bold');pdf.setFontSize(18);pdf.text('AMAR FURNITURE',M,13);
    pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.setTextColor(160,130,80);pdf.text((quote.vendorUid?'B2B Rate Quote':'LathePro Quotation')+'  -  Nashik, Maharashtra',M,20);
    pdf.setTextColor(201,168,76);pdf.setFont('helvetica','bold');pdf.setFontSize(12);pdf.text(quote.quoteNo,W-M,12,{align:'right'});
    pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.setTextColor(160,130,80);
    pdf.text('Date: '+formatDate(quote.date),W-M,19,{align:'right'});
    if(quote.deliveryDate)pdf.text('Delivery: '+formatDate(quote.deliveryDate),W-M,26,{align:'right'});
    y=35;
    // Customer
    pdf.setFillColor(253,248,239);pdf.rect(M,y,W-M*2,12,'F');pdf.setDrawColor(226,217,200);pdf.rect(M,y,W-M*2,12,'S');
    pdf.setTextColor(100,80,40);pdf.setFont('helvetica','bold');pdf.setFontSize(7.5);pdf.text(quote.vendorUid?('B2B: '+(quote.vendorName||'').toUpperCase()+'  -  REF'):'BILL TO',M+2,y+4.5);
    pdf.setFont('helvetica','normal');pdf.setFontSize(9.5);pdf.setTextColor(42,31,14);pdf.text(quote.customerName,M+2,y+9.5);
    if(quote.phone)pdf.text(quote.phone,W-M-2,y+9.5,{align:'right'});
    if(quote.address)pdf.text(quote.address.substring(0,80),M+2,y+13.5);
    y+=17;
    // Table header
    const cols=[M,M+52,M+90,M+110,M+128,M+152,M+170],tW=W-M*2;
    pdf.setFillColor(240,234,220);pdf.rect(M,y,tW,6.5,'F');
    pdf.setTextColor(100,80,40);pdf.setFont('helvetica','bold');pdf.setFontSize(7);
    ['Item / Description','Dimensions','CFT','Qty','Wood Amt','Lathe Amt','Total'].forEach((h,ci)=>pdf.text(h,cols[ci]+1,y+4.5));
    y+=7.5;
    // Items
    for(let i=0;i<quote.items.length;i++){
      const item=quote.items[i],hasP=item.photos&&item.photos.length>0,pS=30,pH=hasP?pS+6:0,rH=13+pH;
      if(y+rH+1>272){pdf.addPage();y=14;}
      const bg=i%2===0?[252,249,243]:[247,243,236];pdf.setFillColor(...bg);pdf.rect(M,y,tW,rH,'F');pdf.setDrawColor(226,217,200);pdf.line(M,y+rH,M+tW,y+rH);
      // Photos inline on left
      if(hasP){const maxP=Math.min(item.photos.length,3);for(let pi=0;pi<maxP;pi++){const pd=photoMap[item.photos[pi]];if(pd){try{pdf.addImage(pd,imgFormat(pd),M+1+pi*(pS+1),y+1,pS,pS);}catch{}}}}
      const tx=hasP?M+1+3*(pS+1)+2:M+2;
      // Item name + wood type
      pdf.setTextColor(42,31,14);pdf.setFont('helvetica','bold');pdf.setFontSize(8.5);
      pdf.text(`${String(i+1).padStart(2,'0')}. ${item.name||'(no description)'}`,tx,y+(hasP?pH/2+1:5));
      pdf.setFont('helvetica','normal');pdf.setFontSize(7);pdf.setTextColor(120,90,50);
      pdf.text(item.woodType,tx,y+(hasP?pH/2+5.5:9.5));
      // Data columns
      const mY=y+(hasP?pH/2+3:6.5);
      pdf.setTextColor(42,31,14);pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);
      pdf.text(`${item.length}"x${item.width}"x${item.thickness}"`,cols[1]+1,mY);
      pdf.text((item._cft||0).toFixed(3),cols[2]+1,mY);
      pdf.text(String(item.qty)+'pcs',cols[3]+1,mY);
      pdf.text(pdfFmt(item._woodTotal||0),cols[4]+1,mY);
      pdf.text(pdfFmt(item._latheTotal||0),cols[5]+1,mY);
      pdf.setFont('helvetica','bold');pdf.setTextColor(100,70,20);
      pdf.text(pdfFmt(item._itemTotal||0),cols[6]+1,mY);
      if(item.notes){pdf.setFont('helvetica','italic');pdf.setFontSize(6.5);pdf.setTextColor(140,110,70);pdf.text('Note: '+item.notes,tx,y+rH-2);}
      y+=rH+1;
    }
    // ── FULL-WIDTH DARK SUMMARY STRIP (Format A + B combined) ──
    if(y+18>272){pdf.addPage();y=14;}
    y+=4;
    const stripH=14;
    pdf.setFillColor(26,18,9);pdf.rect(0,y,W,stripH,'F');

    // Left side — Wood / Lathe / Subtotal columns
    const cols2=[M,M+50,M+100];
    const labels2=['Wood Total','Lathe Total','Subtotal'];
    const vals2=[pdfFmt(quote.subtotalWood||0),pdfFmt(quote.subtotalLathe||0),pdfFmt(quote.subtotal||0)];
    labels2.forEach((lbl,ci)=>{
      pdf.setTextColor(106,80,48);pdf.setFont('helvetica','normal');pdf.setFontSize(6.5);pdf.text(lbl,cols2[ci],y+5);
      pdf.setTextColor(201,168,76);pdf.setFont('helvetica','bold');pdf.setFontSize(8.5);pdf.text(vals2[ci],cols2[ci],y+11);
    });

    // Discount if any
    if(quote.discountAmount>0){
      pdf.setTextColor(106,80,48);pdf.setFont('helvetica','normal');pdf.setFontSize(6.5);pdf.text((quote.vendorUid?'B2B ':'')+'Discount'+(quote.discountType==='pct'?' ('+quote.discountVal+'%)':''),cols2[2]+50,y+5);
      pdf.setTextColor(200,100,80);pdf.setFont('helvetica','bold');pdf.setFontSize(8.5);pdf.text('-'+pdfFmt(quote.discountAmount),cols2[2]+50,y+11);
    }

    // Right side — Grand Total
    pdf.setTextColor(106,80,48);pdf.setFont('helvetica','normal');pdf.setFontSize(7);pdf.text('Grand Total',W-M,y+5,{align:'right'});
    pdf.setTextColor(226,192,104);pdf.setFont('helvetica','bold');pdf.setFontSize(14);pdf.text(pdfFmt(quote.grandTotal||0),W-M,y+12,{align:'right'});
    y+=stripH+8;
    // Terms
    if(y+22>272){pdf.addPage();y=14;}
    pdf.setTextColor(120,100,60);pdf.setFont('helvetica','bold');pdf.setFontSize(7.5);pdf.text('Terms & Conditions',M,y);y+=5;
    pdf.setFont('helvetica','normal');pdf.setFontSize(7);pdf.setTextColor(140,120,80);
    (quote.terms||'').split('\n').forEach(line=>{if(y>272){pdf.addPage();y=14;}pdf.text(line,M,y);y+=4;});
    // Footer
    pdf.setFillColor(26,18,9);pdf.rect(0,285,W,12,'F');pdf.setTextColor(120,100,60);pdf.setFontSize(7);pdf.text('LathePro by Amar Furniture - AppCentrik',W/2,292,{align:'center'});
    return Buffer.from(pdf.output('arraybuffer'));
  }catch(e){throw e;}
}

export async function jobSheetPdf(quote){
  try{
    const pdf=new jsPDF({unit:'mm',format:'a4'});const W=210,M=14,PAGE_H=285,SAFE_BOTTOM=272;let y=0;

    function addHeader(){
      pdf.setFillColor(26,18,9);pdf.rect(0,0,W,30,'F');
      pdf.setTextColor(201,168,76);pdf.setFont('helvetica','bold');pdf.setFontSize(18);pdf.text('AMAR FURNITURE',M,13);
      pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.setTextColor(160,130,80);pdf.text('Lathe Work - Job Sheet',M,20);
      pdf.setFont('helvetica','bold');pdf.setTextColor(201,168,76);pdf.setFontSize(12);pdf.text(quote.quoteNo+' / JOB',W-M,12,{align:'right'});
      pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.setTextColor(160,130,80);pdf.text(formatDate(quote.date),W-M,19,{align:'right'});
      if(quote.deliveryDate){pdf.setTextColor(240,180,60);pdf.text('Deadline: '+formatDate(quote.deliveryDate),W-M,26,{align:'right'});}
      // footer
      pdf.setFillColor(26,18,9);pdf.rect(0,PAGE_H,W,12,'F');pdf.setTextColor(120,100,60);pdf.setFontSize(7);pdf.text('LathePro Job Sheet - Amar Furniture - Nashik',W/2,292,{align:'center'});
    }
    addHeader();
    y=35;

    // Customer bar
    pdf.setFillColor(253,248,239);pdf.rect(M,y,W-M*2,10,'F');pdf.setTextColor(100,80,40);pdf.setFont('helvetica','bold');pdf.setFontSize(7.5);pdf.text('CUSTOMER:',M+2,y+4);pdf.setFont('helvetica','normal');pdf.setFontSize(9.5);pdf.setTextColor(42,31,14);pdf.text(quote.customerName,M+24,y+4);if(quote.phone)pdf.text(quote.phone,W-M-2,y+4,{align:'right'});
    y+=15;

    // Photo dimensions in PDF mm
    const PHOTO_H=80,PHOTO_W=60,PHOTO_GAP=5;
    const photoMap=await preloadPhotos(quote,3);

    for(let i=0;i<quote.items.length;i++){
      const item=quote.items[i];
      const hasP=item.photos&&item.photos.length>0;
      const numPhotos=hasP?Math.min(item.photos.length,3):0;
      // Calculate total height this item needs:
      // header bar(9) + photos row if any(PHOTO_H+10) + specs grid(14+3) + notes(9 if any) + internal notes(10 if any) + spacer(6)
      const itemH=9+(hasP?PHOTO_H+10:0)+17+(item.notes?9:0)+(item.internalNotes?10:0)+6;

      // If this item won't fit, start a new page
      if(y+itemH>SAFE_BOTTOM){
        pdf.addPage();
        addHeader();
        y=35;
      }

      // Item header bar
      pdf.setFillColor(42,34,16);pdf.rect(M,y,W-M*2,7,'F');pdf.setTextColor(201,168,76);pdf.setFont('helvetica','bold');pdf.setFontSize(8.5);
      pdf.text('ITEM '+String(i+1).padStart(2,'0')+' · '+item.woodType,M+2,y+4.8);
      pdf.text(item.name||'(no description)',W/2,y+4.8,{align:'center'});
      pdf.text('QTY: '+item.qty+' pcs',W-M-2,y+4.8,{align:'right'});
      y+=9;

      // Reference photos — landscape rectangle layout (PHOTO_W x PHOTO_H each)
      if(hasP){
        pdf.setFontSize(7);pdf.setTextColor(140,120,80);pdf.setFont('helvetica','normal');
        pdf.text('Reference Photos:',M,y+3);y+=5;
        for(let pi=0;pi<numPhotos;pi++){
          const pd=photoMap[item.photos[pi]];if(pd){try{pdf.addImage(pd,imgFormat(pd),M+pi*(PHOTO_W+PHOTO_GAP),y,PHOTO_W,PHOTO_H,'','FAST');}catch(e){console.warn('Photo error',e);}}
        }
        y+=PHOTO_H+5;
      }

      // Specs grid
      const cW=(W-M*2)/2;
      [{l:'Dimensions',v:item.length+'" x '+item.width+'" x '+item.thickness+'"'},{l:'Wood Type',v:item.woodType},{l:'CFT/piece',v:(item._cft||0).toFixed(4)},{l:'Quantity',v:item.qty+' pieces'}].forEach((s,si)=>{
        const cx=M+(si%2)*cW,ry=y+Math.floor(si/2)*7;
        pdf.setFillColor(si%4<2?250:244,si%4<2?248:242,si%4<2?240:232);pdf.rect(cx,ry,cW,7,'F');
        pdf.setTextColor(120,100,60);pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.text(s.l+':',cx+2,ry+4.5);
        pdf.setTextColor(42,31,14);pdf.setFont('helvetica','bold');pdf.text(s.v,cx+cW/2,ry+4.5);
      });
      y+=14+3;

      // Client notes
      if(item.notes){
        pdf.setFillColor(255,248,220);pdf.rect(M,y,W-M*2,7,'F');
        pdf.setTextColor(140,100,20);pdf.setFont('helvetica','bold');pdf.setFontSize(7);pdf.text('Special Instructions: ',M+2,y+3.5);
        pdf.setFont('helvetica','normal');pdf.text(item.notes,M+42,y+3.5);
        y+=9;
      }

      // Internal notes
      if(item.internalNotes){
        pdf.setFillColor(255,248,235);pdf.rect(M,y,W-M*2,8,'F');
        pdf.setFillColor(176,90,26);pdf.rect(M,y,2,8,'F');
        pdf.setTextColor(176,90,26);pdf.setFont('helvetica','bold');pdf.setFontSize(7);pdf.text('INTERNAL NOTES:',M+4,y+3.5);
        pdf.setFont('helvetica','normal');pdf.setTextColor(80,40,10);pdf.text(item.internalNotes,M+38,y+3.5);
        y+=10;
      }

      y+=6; // spacer between items
    }

    // Deadline box
    if(quote.deliveryDate){
      if(y+12>SAFE_BOTTOM){pdf.addPage();addHeader();y=35;}
      pdf.setFillColor(255,240,200);pdf.rect(M,y,W-M*2,9,'F');pdf.setTextColor(180,100,20);pdf.setFont('helvetica','bold');pdf.setFontSize(9.5);pdf.text('DEADLINE: '+formatDate(quote.deliveryDate),W/2,y+6.2,{align:'center'});y+=13;
    }

    // Signatures
    if(y+22>SAFE_BOTTOM){pdf.addPage();addHeader();y=35;}
    y+=6;
    pdf.setDrawColor(180,160,100);pdf.setLineWidth(0.3);
    pdf.line(M,y+14,M+60,y+14);pdf.line(W-M-60,y+14,W-M,y+14);
    pdf.setFontSize(7);pdf.setTextColor(140,120,80);
    pdf.text('Supervisor Signature',M,y+18);pdf.text('Worker Signature',W-M,y+18,{align:'right'});

    return Buffer.from(pdf.output('arraybuffer'));
  }catch(e){throw e;}
}
