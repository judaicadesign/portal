(function(){
 'use strict';
 const $=id=>document.getElementById(id),core=()=>window.JDPrintPDF;
 const bookletMode=document.body.dataset.pdfMode==='booklet'||new URLSearchParams(location.search).get('modo')==='cuadernillo';
 let source=null,name='',info=null,originalDoc=null,resultDoc=null,view='original',page=1,outputURL=null,busy=false,renderTask=null,renderVersion=0,resultLayout=null;
 let enginePromise, writerPromise,markResults=[],marksAnalyzed=false,preparedKey=null;
 const exportBox=$('result-summary'),download=$('download'),confirm=$('checked-preview');
 const quick=document.createElement('div');quick.id='print-settings-summary';quick.className='hint';quick.setAttribute('aria-live','polite');$('generate').before(quick);
 const ready=document.createElement('button');ready.type='button';ready.textContent='Ir a revisar y descargar';ready.hidden=true;ready.className='secondary';ready.style.cssText='width:100%;margin-top:10px';$('generate').after(ready);ready.onclick=()=>go('preview-section');
 const pager=document.querySelector('.pager'),canvasWrap=$('canvas-wrap'),preview=$('preview-section');
 canvasWrap.after(pager);pager.after(exportBox);exportBox.prepend(download);
 preview.querySelector('.preview-heading .eyebrow')?.remove();
 $('page-label').setAttribute('aria-live','polite');$('page-label').setAttribute('aria-atomic','true');
 for(const [id,points] of [['previous','15 18 9 12 15 6'],['next','9 18 15 12 9 6']]){$(id).innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="'+points+'"/></svg>';}
 confirm.parentElement.hidden=true;download.textContent='Confirmar y descargar PDF';download.classList.remove('disabled');
 const exportHint=document.createElement('p');exportHint.className='hint';exportHint.textContent='Comprobá las caras, el corte y el fondo antes de descargar.';exportBox.append(exportHint);
 const topExport=document.createElement('button');topExport.type='button';topExport.className='secondary';topExport.hidden=true;topExport.textContent='Ir a revisión y descarga';topExport.style.cssText='width:100%;margin-bottom:12px';$('status').after(topExport);topExport.onclick=()=>go('preview-section');
 function settingsKey(){return JSON.stringify([...$('options').querySelectorAll('input,select')].map(el=>[el.id||el.dataset.page,el.type==='checkbox'?el.checked:el.value]));}
 function updateQuick(){if(!info)return;quick.textContent='Marcas de corte: '+($('marks').checked?'sí, nuevas marcas en el PDF':'no se agregan')+' · Demasía por lado: '+$('bleed').value+' mm'+(Number($('bleed').value)>0?' · '+($('fill').selectedOptions[0]?.textContent||''):'')+'.';if(bookletMode&&!$('marks').checked)quick.textContent+=' Las marcas originales fuera del corte no se conservan al imponer.';}

 const cdns=['https://cdn.jsdelivr.net/npm/','https://unpkg.com/'];
 function loadWriter(){
  if(window.PDFLib)return Promise.resolve();
  return writerPromise||(writerPromise=(async()=>{
   for(const cdn of cdns){
    if(await new Promise(resolve=>{
     const script=document.createElement('script');
     const finish=loaded=>{clearTimeout(timer);script.remove();resolve(loaded);};
     const timer=setTimeout(()=>finish(false),12000);
     script.src=cdn+'pdf-lib@1.17.1/dist/pdf-lib.min.js';
     script.onload=()=>finish(!!window.PDFLib);
     script.onerror=()=>finish(false);
     document.head.append(script);
    }))return;
   }
   throw Error('No se pudo cargar el motor PDF. Revisá la conexión y volvé a elegir tu archivo.');
  })().catch(error=>{writerPromise=null;throw error;}));
 }
 function engine(){return enginePromise||(enginePromise=(async()=>{
  for(const cdn of cdns){
   const base=cdn+'pdfjs-dist@6.4.299/';
   try{
    const pdf=await import(base+'legacy/build/pdf.min.mjs');
    pdf.GlobalWorkerOptions.workerSrc=base+'legacy/build/pdf.worker.min.mjs';
    return {pdf,base};
   }catch{}
  }
  throw Error('No se pudo cargar la vista previa. Revisá la conexión y volvé a elegir tu PDF.');
 })().catch(error=>{enginePromise=null;throw error;}));}
 async function previewDoc(bytes){
  const {pdf,base}=await engine();
  const task=pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/'});
  try{return await task.promise;}
  catch{
   await task.destroy?.().catch(()=>{});
   enginePromise=null;
   throw Error('No se pudo abrir la vista previa. Revisá la conexión y volvé a elegir tu PDF.');
  }
 }
 function status(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error);}
 const mm=v=>(v/core().MM).toLocaleString('es-AR',{maximumFractionDigits:2});
 function lock(value){busy=value;$('options').disabled=value;$('pdf-file').disabled=value;$('generate').disabled=value||(bookletMode&&(!info||info.count<2));$('generate').textContent=value?'Preparando…':bookletMode?'Armar cuadernillo y ver resultado':'Preparar PDF y abrir vista previa';}
 function invalidate(){
  const hadResult=!!outputURL;preparedKey=null;ready.hidden=true;topExport.hidden=true;
  if(hadResult)status('Cambiaste los ajustes. El PDF anterior ya no corresponde: volvé a armarlo para descargar.');
  resultLayout=null;
  $('result-summary').hidden=true;$('plan-details').hidden=true;$('view-result').disabled=true;$('view-result').textContent='Resultado pendiente';$('checked-preview').checked=false;$('download').removeAttribute('href');$('download').classList.add('disabled');$('download').setAttribute('aria-disabled','true');
  if(outputURL){URL.revokeObjectURL(outputURL);outputURL=null;}
  if(view==='result'){view='original';page=1;render();}if(resultDoc){resultDoc.destroy();resultDoc=null;}
 }
 function go(id){const el=$(id);const step=id==='review-section'||id==='corrections-section'?'corrections-section':id==='result-summary'?'preview-section':id;const selected=document.querySelector('.steps [data-go="'+step+'"]');if(selected){document.querySelectorAll('.steps [aria-current]').forEach(b=>b.removeAttribute('aria-current'));selected.setAttribute('aria-current','step');}for(let parent=el?.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;el?.scrollIntoView?.({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});if(el){el.setAttribute('tabindex','-1');el.focus({preventScroll:true});}}
 if(bookletMode){
  document.body.dataset.pdfMode='booklet';document.title='Ordenar páginas para doblar · Judaica Design';
  document.querySelector('.intro h1').textContent='Ordenar páginas para doblar';
  document.querySelector('.intro>p:last-child').textContent='Convertí las páginas de tu librito o revista en hojas listas para imprimir doble faz, doblar al medio y abrochar. Elegí apertura hebrea o española.';
  document.querySelector('.intro .eyebrow').textContent='LIBRITOS Y REVISTAS · ARMADO PARA IMPRIMIR';
  document.querySelector('.upload strong').textContent='Elegí el PDF con las páginas en orden de lectura';
  const extra=document.createElement('details'),summary=document.createElement('summary');extra.id='extra-options';extra.className='extra-options';summary.textContent='Ajustes opcionales: marcas, demasía y numeración';extra.append(summary,$('review-section'),$('corrections-section'));$('options').prepend($('output-section'));$('options').append(extra);const actions=document.createElement('div');actions.className='card';actions.append(quick,$('generate'),ready);$('options').append(actions);
  $('output-section').querySelector('h2').textContent='Armá tu cuadernillo';$('output-section').querySelector('.eyebrow').textContent='01 · ORDEN DE IMPRESIÓN';
  $('other-tool').innerHTML='¿Solo necesitás revisar medidas o marcas? <a href="../pdf/">Abrir revisión de PDF →</a>';
  $('single-page-note').textContent='Para armar un cuadernillo necesitás al menos dos páginas. Este PDF tiene una sola. Usá Revisar mi PDF para preparar una hoja suelta.';
  $('fold-section').hidden=true;$('booklet').checked=true;
  const steps=document.querySelector('.steps');steps.replaceChildren();for(const [id,text] of [['output-section','Armar'],['corrections-section','Ajustes'],['preview-section','Revisar']]){const b=document.createElement('button');b.type='button';b.dataset.go=id;b.textContent=text;b.setAttribute('aria-label',id==='output-section'?'Armar cuadernillo':id==='corrections-section'?'Ajustes opcionales':'Revisar y descargar');if(id==='output-section')b.setAttribute('aria-current','step');steps.append(b);}
 }
 document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
 function updateFill(){
  const mode=$('fill').value;$('color-label').hidden=mode!=='color';$('page-colors').hidden=mode!=='page-colors';
  $('fill-help').textContent=mode==='none'?'No agrega fondo. Si pedís más demasía de la que tiene el PDF, te vamos a pedir que elijas cómo completarla. Con 0 mm podés agregar marcas sin inventar fondo.':mode==='white'?'Agrega blanco en la franja exterior de todas las páginas. Elegilo si todos sus bordes son blancos.':mode==='color'?'Agrega el color elegido en la franja exterior de todas las páginas. No cambia el diseño interior.':'Elegí el color del borde de cada página: podés combinar páginas blancas y páginas de color. No extiende fotos ni ilustraciones.';
 }
 function trimSize(){return $('custom-trim').checked?{width:Number($('trim-width').value),height:Number($('trim-height').value)}:undefined;}
 function finding(title,text,action,fn,warn=false){const div=document.createElement('div');div.className='finding'+(warn?' warn':'');const strong=document.createElement('strong'),p=document.createElement('p');strong.textContent=title;p.textContent=text;div.append(strong,p);if(action){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=action;button.onclick=()=>{if(busy)return;invalidate();fn();updateFill();updateFolds();status('Opción seleccionada. Prepará el PDF para ver el cambio.');};div.append(button);}$('findings').append(div);}
 function review(){
  if(!source)return;info=core().inspect(source.doc,trimSize());$('findings').replaceChildren();
  const first=info.pages[0];finding(info.count+(info.count===1?' página':' páginas'),mm(first.viewTrim.width)+' × '+mm(first.viewTrim.height)+' mm'+(info.mixed?' · Hay medidas diferentes.':' · Medida final uniforme.'),null,null,info.mixed);
  finding(info.hasThreeMM?'Demasía identificada: al menos 3 mm':'No se identifica una demasía de 3 mm',info.hasThreeMM?'Las cajas del PDF dejan espacio suficiente. Revisá visualmente que el fondo se prolongue hasta el borde.':'Las cajas del PDF no identifican 3 mm por lado en todas las páginas. Eso no prueba que no haya demasía dibujada: si la medida de corte no está definida, indicála antes de corregir.',info.hasThreeMM?null:'Elegir cómo completar',()=>{$('bleed').value=3;go('corrections-section');$('fill').focus({preventScroll:true});},!info.hasThreeMM);
  const checked=markResults.length===info.count&&!markResults.some(m=>m.status==='not-checked'),detected=markResults.filter(m=>m.status==='detected').length,possible=markResults.filter(m=>m.status==='possible').length;
  if(checked&&detected===info.count)finding('Marcas de corte vectoriales identificadas','Se encontró el patrón de ocho marcas alineadas con el corte en '+detected+(detected===1?' página.':' páginas.')+' Se conservan en revisión de PDF si no pedís reconstruirlas; al imponer se reemplazan por las marcas del pliego si están activadas. La detección es orientativa.');
  else if(checked&&(detected||possible))finding('Marcas de corte detectadas en parte del archivo',detected+' páginas con el patrón completo y '+possible+' con posibles marcas. Revisá las otras páginas antes de reconstruir.',null,null,true);
  else finding(checked?'No pudimos detectar marcas de corte':marksAnalyzed?'No pudimos comprobar las marcas de corte':'Marcas de corte por revisar',checked?'Son las pequeñas líneas que indican dónde cortar el papel. Podrían estar dibujadas como imagen y no ser detectables. Revisá la vista previa antes de agregar otras.':'Comprobá las marcas respecto de la medida final elegida. Si el análisis no se puede completar, revisá el original visualmente.',checked?'Agregar marcas de corte':'Analizar marcas',checked?()=>{$('marks').checked=true;go('corrections-section');}:reanalyzeMarks,checked||marksAnalyzed);
  $('booklet-control').hidden=true;$('single-page-note').hidden=info.count>=2;$('booklet').disabled=bookletMode||info.count<2;if(info.count<2)$('booklet').checked=false;
  $('direction-label').hidden=info.count<2||(!$('booklet').checked&&!$('numbering').checked);
  if(info.rotated)finding('Orientación del PDF reconocida','Al preparar el archivo se aplicará su rotación interna automáticamente, conservando el contenido vectorial. Podés elegir un giro adicional en el armado del cuadernillo.');
  $('page-dimensions').replaceChildren();for(const p of info.pages){const row=document.createElement('tr');for(const text of [p.number,mm(p.viewTrim.width)+' × '+mm(p.viewTrim.height)+' mm',mm(Math.min(...Object.values(p.available)))+' mm']){const td=document.createElement('td');td.textContent=text;row.append(td);}$('page-dimensions').append(row);}
  $('booklet-note').textContent=info.blankPages?'Se agregarán '+info.blankPages+' páginas en blanco al final para completar el múltiplo de 4.':'La cantidad de páginas ya es múltiplo de 4.';
 }
 async function scanMarks(){
  markResults=[];const {pdf:p}=await engine();
  for(let i=0;i<info.count;i++){
   try{const page=await originalDoc.getPage(i+1),list=await page.getOperatorList();markResults.push(window.JDPDFMarks.detect(list,p.OPS,info.pages[i].trim));}
   catch{markResults.push({status:'not-checked',count:0});}
   if(i%10===0){status('Revisando marcas: '+(i+1)+' / '+info.count+' páginas…');await new Promise(r=>setTimeout(r,0));}
  }marksAnalyzed=true;
 }
 async function reanalyzeMarks(){lock(true);try{await scanMarks();review();status('Análisis de marcas actualizado.');}catch(e){status(e.message,true);}finally{lock(false);}}
 function foldSettings(){return $('fold-type').value==='none'?null:{panels:Number($('fold-type').value),style:$('fold-style').value,insetMM:Number($('fold-inset').value),positions:$('fold-custom').value,flap:$('fold-flap').value,mirrorBack:$('fold-mirror').checked};}
 function updateFolds(){
  updateBooklet();updateQuick();
  const settings=foldSettings();$('fold-options').hidden=!settings;$('booklet-note').hidden=!$('booklet').checked;$('duplex-note').hidden=!$('booklet').checked;$('direction-label').hidden=!info||info.count<2||(!$('booklet').checked&&!$('numbering').checked);
  $('fold-inset-label').hidden=$('fold-style').value!=='roll';$('fold-flap-label').hidden=$('fold-style').value!=='roll';$('fold-custom-label').hidden=$('fold-style').value!=='custom';
  const roll=$('fold-style').querySelector('[value="roll"]');roll.disabled=$('fold-type').value!=='3';
  if(settings&&info){try{const pos=core().foldPositions(info.pages[0].trim.width/core().MM,settings);$('fold-plan').textContent='Frente: '+pos.map(n=>n.toLocaleString('es-AR',{maximumFractionDigits:2})+' mm').join(' / ')+'.'+(settings.mirrorBack?' Dorso: posiciones reflejadas.':'');}catch(e){$('fold-plan').textContent=e.message;}}
 }
 function bookletOptions(){return{pageRotation:$('page-rotation').value,sheetOrientation:$('sheet-orientation').value,direction:$('direction').value,bleedMM:Number($('bleed').value),marks:$('marks').checked};}
 function printAdvice(layout){return 'Imprimí al 100 %, una página del PDF por cara y doble faz: volteo por borde '+(layout.duplexEdge==='short'?'corto':'largo')+'. No vuelvas a activar «Folleto» en la impresora: el archivo ya está ordenado. Si tu impresora abrocha, elegí abrochado al centro sobre el pliegue. Probá una hoja antes de imprimir la tirada. No incluye compensación por espesor ni división en cuadernillos.';}
 function updateBooklet(){
  const enabled=!!info&&info.count>1&&$('booklet').checked;
  $('booklet-orientation').hidden=!enabled;if(!enabled)return;
  try{
   const layout=core().bookletLayout(info,bookletOptions()),pair=core().bookletPlan(info.count,$('direction').value)[0].pages,sheet=$('booklet-sheet');
   sheet.style.aspectRatio=layout.width+'/'+layout.height;sheet.classList.toggle('turned',layout.sheetRotation===90);
   $('booklet-first-page').textContent=pair[0]===null?'En blanco':pair[0]===1?'1 · Tapa':'Página '+pair[0];
   $('booklet-second-page').textContent=pair[1]===null?'En blanco':pair[1]===1?'1 · Tapa':'Página '+pair[1];
   sheet.querySelectorAll('.page-up').forEach(el=>el.style.transform='rotate('+((layout.pageRotation+layout.sheetRotation)%360)+'deg)');
   const direction=$('direction').value==='rtl'?'derecha (lectura hebrea)':'izquierda (lectura española)',axis=layout.spineAxis==='vertical'?'vertical':'horizontal';
   $('binding-help').textContent='Lomo del libro: '+direction+'. En esta hoja, el pliegue y el abrochado van por el centro '+axis+'. Papel: '+mm(layout.width)+' × '+mm(layout.height)+' mm.';
   sheet.setAttribute('aria-label','Primera hoja: '+$('booklet-first-page').textContent+' y '+$('booklet-second-page').textContent+'. Pliegue y abrochado por el centro '+axis+'.');
   $('duplex-note').textContent=printAdvice(layout);
  }catch(e){$('binding-help').textContent=e.message;}
 }
 function previewSpine(){
  const wrap=$('canvas-wrap');wrap.classList.toggle('show-spine',view==='result'&&!!resultLayout);wrap.classList.toggle('spine-horizontal',resultLayout?.spineAxis==='horizontal');
 }
 async function render(){
  const version=++renderVersion,doc=view==='result'?resultDoc:originalDoc;previewSpine();
  if(!doc)return;
  page=Math.max(1,Math.min(page,doc.numPages));const requestedPage=page;
  const imposed=view==='result'&&!!resultLayout;
  $('page-label').textContent=(imposed?'Cara ':'Página ')+requestedPage+' de '+doc.numPages;
  $('previous').disabled=requestedPage===1;$('next').disabled=requestedPage===doc.numPages;
  $('preview-title').textContent=view==='result'?'PDF preparado':'Archivo original';$('view-original').setAttribute('aria-pressed',view==='original');$('view-result').setAttribute('aria-pressed',view==='result');
  $('preview-status').textContent='Cargando '+(imposed?'cara':'página')+'…';canvasWrap.setAttribute('aria-busy','true');
  const pending=renderTask;
  if(pending){pending.cancel();try{await pending.promise;}catch{}if(renderTask===pending)renderTask=null;}
  if(version!==renderVersion)return;
  let task=null;
  try{
   const p=await doc.getPage(requestedPage);if(version!==renderVersion)return;
   const base=p.getViewport({scale:1}),scale=Math.min(2,1200/Math.max(base.width,base.height)),viewport=p.getViewport({scale}),canvas=$('pdf-preview');
   canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   task=p.render({canvasContext:canvas.getContext('2d'),viewport});renderTask=task;
   await task.promise;
   if(version===renderVersion){$('preview-status').textContent=view==='result'?resultLayout?'Guía de pliegue y abrochado (no se imprime).':'Revisá el corte, el fondo y la numeración.':'Vista del archivo original, sin cambios.';}
  }catch(e){if(version===renderVersion&&e.name!=='RenderingCancelledException')$('preview-status').textContent='No se pudo mostrar esta página. Probá volver a abrir el PDF.';}
  finally{if(task&&renderTask===task)renderTask=null;if(version===renderVersion)canvasWrap.setAttribute('aria-busy','false');}
 }
 $('pdf-file').addEventListener('change',async e=>{
  if(busy)return;const file=e.target.files[0];if(!file)return;lock(true);status('Leyendo el PDF…');
  const previous=originalDoc;
  try{
   if(file.size>core().MAX_BYTES)throw Error('El archivo supera 200 MB. Exportá una copia más liviana.');if(file.size>75*1024*1024)status('Leyendo un archivo grande. Puede tardar; para este tamaño conviene usar una computadora.');
   const bytes=new Uint8Array(await file.arrayBuffer());if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))throw Error('El archivo elegido no parece ser un PDF.');
   await loadWriter();
   const doc=await core().load(bytes);
   core().inspect(doc);
   const candidate=await previewDoc(bytes);
   try{await candidate.getPage(1);}
   catch(error){await candidate.destroy().catch(()=>{});throw error;}
   view='original';page=1;
   invalidate();
   originalDoc=candidate;
   source={bytes,doc};name=file.name;markResults=[];marksAnalyzed=false;$('fold-type').value='none';$('fold-style').value='equal';updateFolds();
   $('page-rotation').value='auto';$('sheet-orientation').value='auto';$('custom-trim').checked=false;$('trim-width').disabled=true;$('trim-height').disabled=true;$('marks').checked=bookletMode;$('numbering').checked=false;$('number-options').hidden=true;$('booklet').checked=bookletMode;$('booklet-note').hidden=true;$('duplex-note').hidden=true;$('fill').value='none';$('color-label').hidden=true;
   review();$('page-colors').replaceChildren();for(let n=1;n<=info.count;n++){const label=document.createElement('label');label.textContent='Página '+n;const input=document.createElement('input');input.type='color';input.value='#ffffff';input.dataset.page=n;label.append(input);$('page-colors').append(label);}updateFill();$('bleed').value=info.hasThreeMM?3:0;$('trim-width').value=(info.pages[0].viewTrim.width/core().MM).toFixed(2);$('trim-height').value=(info.pages[0].viewTrim.height/core().MM).toFixed(2);$('number-to').value=info.count;$('number-from').value=1;$('number-from').max=info.count;$('number-to').max=info.count;
   $('editor').hidden=false;$('file-name').textContent=name+' · Se procesa en tu dispositivo.';await render();if(previous)await previous.destroy().catch(()=>{});if(!bookletMode)await scanMarks();review();updateFolds();if(bookletMode){status(info.count<2?'Este PDF tiene una sola página. Necesitás al menos dos para armar un cuadernillo.':'PDF listo. Elegí la apertura y presioná «Armar cuadernillo y ver resultado».',info.count<2);go('output-section');}else status('Archivo revisado. Elegí las correcciones y prepará tu PDF.');
  }catch(e){
   $('pdf-file').value='';
   const preserved=previous&&originalDoc===previous?' Seguís trabajando con el PDF anterior.':'';
   status((e.message||'No pudimos abrir el archivo.')+preserved,true);
  }finally{lock(false);}
 });
 function optionsChanged(e){if(bookletMode){$('booklet').checked=!!info&&info.count>1;$('fold-type').value='none';}if(busy)return;if(outputURL&&preparedKey===settingsKey())return;invalidate();updateFill();$('number-options').hidden=!$('numbering').checked;$('booklet-note').hidden=!$('booklet').checked;$('duplex-note').hidden=!$('booklet').checked;$('trim-width').disabled=!$('custom-trim').checked;$('trim-height').disabled=!$('custom-trim').checked;$('direction-label').hidden=!info||info.count<2||(!$('booklet').checked&&!$('numbering').checked);if(e.target.id==='fold-type'&&$('fold-type').value!=='none'){$('booklet').checked=false;$('marks').checked=true;if($('fold-type').value!=='3'&&$('fold-style').value==='roll')$('fold-style').value='equal';}if(e.target.id==='booklet'&&$('booklet').checked)$('fold-type').value='none';updateFolds();if(['custom-trim','trim-width','trim-height'].includes(e.target.id)){try{markResults=[];marksAnalyzed=false;review();status('Medida final actualizada. Revisá el resultado antes de descargar.');}catch(err){status(err.message,true);}}}
 $('options').addEventListener('input',optionsChanged);$('options').addEventListener('change',optionsChanged);
 $('prepare-form').addEventListener('submit',async e=>{
  e.preventDefault();if(!source||busy)return;if(bookletMode&&info.count<2){status('Necesitás al menos dos páginas para armar un cuadernillo.',true);go('status');return;}invalidate();lock(true);status('Preparando una copia del PDF…');
  try{
   const options={finalSize:trimSize(),marks:$('marks').checked,bleedMM:Number($('bleed').value),fill:$('fill').value,color:$('fill-color').value,booklet:bookletMode||$('booklet').checked,...bookletOptions()};
   if(options.fill==='page-colors'){options.fill='color';options.pageColors=Object.fromEntries([...$('page-colors').querySelectorAll('input')].map(el=>[el.dataset.page,el.value]));}if(foldSettings())options.folds=foldSettings();
   if($('numbering').checked)options.numbering={from:Number($('number-from').value),to:Number($('number-to').value),start:Number($('number-start').value),position:$('number-position').value,size:Number($('number-size').value),inset:Number($('number-inset').value)};
   const result=await core().prepare(source.bytes,options);resultLayout=result.layout;resultDoc=await previewDoc(result.bytes);outputURL=URL.createObjectURL(new Blob([result.bytes],{type:'application/pdf'}));preparedKey=settingsKey();ready.hidden=false;topExport.hidden=false;download.classList.remove('disabled');download.setAttribute('aria-disabled','false');$('download').href=outputURL;$('download').download=name.replace(/\.pdf$/i,'')+(options.booklet?'-folleto':'-preparado')+'.pdf';$('result-summary').hidden=false;$('view-result').disabled=false;$('view-result').textContent='Resultado listo';view='result';page=1;
   $('result-info').textContent=options.booklet?result.pageCount+' caras · '+(result.pageCount/2)+' hojas · Apertura '+(options.direction==='rtl'?'hebrea':'española')+'\nPapel mínimo: '+mm(result.layout.width)+' × '+mm(result.layout.height)+' mm':result.pageCount+' páginas preparadas';
   $('result-info').textContent+='\nMarcas de corte: '+(options.marks?'sí':options.booklet?'no incluidas':'no se agregaron nuevas')+' · Demasía: '+options.bleedMM+' mm por lado';
   exportHint.textContent='Comprobá las caras y el corte antes de descargar.'+(options.bleedMM>0?(options.fill==='none'?' Se usa el fondo existente; revisá su continuidad.':' Se completó el margen faltante con el fondo seleccionado; revisá su continuidad.'):'');
   $('plan').replaceChildren();if(result.plan){for(const side of result.plan){const line=document.createElement('p');line.textContent='Hoja '+side.sheet+' · '+side.side+' · '+(result.layout.sheetRotation?'Arriba: ':'Izquierda: ')+(side.pages[0]??'blanca')+(result.layout.sheetRotation?' / Abajo: ':' / Derecha: ')+(side.pages[1]??'blanca');$('plan').append(line);}$('plan-details').hidden=false;}
   await render();if(outputURL){go('preview-section');status('Resultado preparado. Revisá la vista previa y elegí «Confirmar y descargar PDF».');}
  }catch(err){invalidate();status(err.message||'No se pudo preparar este PDF.',true);go('status');}finally{lock(false);}
 });
 $('download').addEventListener('click',e=>{if(!outputURL||preparedKey!==settingsKey()){e.preventDefault();invalidate();status('Volvé a preparar el PDF antes de descargar.',true);return;}confirm.checked=true;status('PDF preparado. Si el navegador abre una vista del archivo, usá Compartir o Guardar en Archivos.');});
 $('view-original').onclick=()=>{view='original';page=1;render();};$('view-result').onclick=()=>{if(resultDoc){view='result';page=1;render();}};
 function navigate(delta){const doc=view==='result'?resultDoc:originalDoc;if(!doc)return;const target=Math.max(1,Math.min(page+delta,doc.numPages));if(target===page)return;page=target;render();}
 $('previous').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
 window.addEventListener('pagehide',event=>{if(!event.persisted&&outputURL)URL.revokeObjectURL(outputURL);});
})();
