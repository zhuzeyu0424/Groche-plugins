/* Roche reference enhancement 0.9.2 */
(()=>{
// Shared by these two plugins. One entry point, removable handlers, no polling
// and no reassignment after asynchronous initialization.
function rocheFetchCoordinator(){
  const key=Symbol.for('roche.plugins.fetch-coordinator.v1');
  if(window[key])return window[key];
  const base=window.fetch,entries=new Map();let top=base;
  function dispatch(input,init){return top.call(this,input,init);}
  function rebuild(){let next=base;for(const e of entries.values()){e.next=next;next=e.handler;}top=next;}
  const hub={
    register(id,build){
      if(entries.has(id))throw Error('Duplicate request handler: '+id);
      const entry={next:base,handler:null};
      entry.handler=build(function(input,init){return entry.next.call(this,input,init);});
      if(typeof entry.handler!=='function')throw Error('Invalid request handler');
      entries.set(id,entry);rebuild();
      // Preserve wrappers installed by other applications. Never chase/re-wrap fetch.
      if(window.fetch===base)window.fetch=dispatch;
      return ()=>{if(entries.get(id)!==entry)return;entries.delete(id);rebuild();if(!entries.size&&window.fetch===dispatch)window.fetch=base;};
    },
    status(){return {handlers:[...entries.keys()],entryUnchanged:window.fetch===dispatch};}
  };
  Object.defineProperty(window,key,{value:hub,configurable:true});
  return hub;
}

// Optional, per-owner data. Keep older profiles and their preset snapshots unchanged.
const portraitSlots={lookA:'露发整体形象 1',lookB:'露发整体形象 2',upper:'上臂纹身',forearm:'前臂纹身',wrist:'手腕纹身'};
const portraitDirections={
  phone:['原生手机实拍','Use ordinary phone optics, true material colours, a gentle falloff in focus and a little sensor texture only in deep shade.','beauty mode, crunchy sharpening, artificial lens blur'],
  soft:['低饱和生活感','Unless the scene calls for a specific palette, keep strong colours like reds and greens subdued but distinct. Preserve subtle differences in skin, cloth and shadow. Let neutral surfaces stay close to neutral away from coloured light.','all-over amber tint, crushed blacks, grey wash, synthetic glow'],
  mist:['轻雾随拍',
    'An unedited phone snapshot. Neutral white balance, subdued colour, one dominant source of available light. Very light optical diffusion and low microcontrast. Fine edges look soft even in focus. Keep dark fabrics deep and textured. Let bright whites fade gently into nearby tones. Distant outlines stay readable while their contrast falls away. Keep skin texture subtle where visible. Unless a pose is requested, frame the moment slightly off-centre and let attention follow the action.',
    'yellow cast, oversaturation, aggressive HDR, digital oversharpening, crushed blacks, exaggerated pores, waxy skin, beauty filters, forced smiles, staged poses, fake bokeh, uniform blur, white veil, artificial fog, lens flare, glitter, advertising gloss, added text, logos, watermarks'],
  close:['恋人视角抓拍','Use the stated camera position. If people interact, time the shot to one person responding to the other. Keep their different rhythms, weight and distance.','synchronised posing, forced smiles, staged embrace'],
  off:['沿用原拍法','','']
};
function cleanPortraitDetails(raw,valid){
  const out={};
  for(const [key,title] of Object.entries(portraitSlots)){
    if(!raw[key])continue;
    if(!valid(raw[key]))throw Error(title+'格式无效或过大。');
    out[key]=raw[key];
  }
  if(['left','right'].includes(raw.side))out.side=raw.side;
  if(['wrist','shoulder'].includes(raw.top))out.top=raw.top;
  if(Object.hasOwn(portraitDirections,raw.tone))out.tone=raw.tone;
  for(const k of ['positive','negative'])if(typeof raw[k]==='string'&&raw[k].trim())out[k]=raw[k].trim().slice(0,600);
  if(raw.online===true)out.online=true;
  return out;
}
function portraitPrompt(text,profile,channel,refs){
  if(!profile?.enabled||!['online','offline'].includes(channel))return text;
  const d=profile.portraitDetails||{};
  if(channel==='online'&&!d.online)return text;
  const [,pos,neg]=portraitDirections[d.tone]||portraitDirections.soft;
  const face=refs.some(r=>['identity','appearance'].includes(r.role)||r.part==='eyes'||r.part==='look');
  const gaze=face&&pos?'Keep the requested emotion. Let open eyes converge on the actual point of interest. The lids and brows can move with a reaction, even above a mask. Respect closed eyes and deliberate camera contact.':'';
  // Roche can already include global photography settings. Keep its text verbatim.
  const normalized=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
  const prior=normalized(text);
  const missing=s=>s&&!prior.includes(normalized(s));
  const negatives=[neg,face&&neg?'fixed glassy stare, copied reference expressions':'',d.negative].filter(Boolean);
  const avoid=[...new Set(negatives.filter(missing))].join(', ');
  const addition=[...new Set([pos,gaze,d.positive,avoid?'Avoid: '+avoid:''].filter(missing))].join(' ');
  return addition&&!text.includes(addition)?text+'\n\n'+addition:text;
}

// Read only this person's clause, never the other wearer's clothes or a global negative prompt.
function armCovered(t){
  const positive=t.replace(/(?:未|不|没有)(?:卷|挽|撸)袖|sleeves? (?:not rolled up|rolled down)|(?:rolled|pulled) (?:the )?sleeves? down/gi,'');
  const long=/长袖|卫衣|夹克|外套|毛衣|大衣|风衣|袖子放下|\b(?:long[- ]sleeve[ds]?|hoodie|jacket|sweater|coat|sleeves down)\b/i.test(t);
  const rolled=/挽袖|卷袖|撸袖|(?:挽|卷|撸|推|拉).{0,4}袖|袖.{0,4}(?:卷起|挽起|撸起)|(?:rolled|pushed|pulled|rolling|pushing).{0,15}sleeves?|sleeves? (?:are )?(?:rolled|pushed|pulled) up/i.test(positive);
  const exposed=/露出.{0,8}(?:手腕|前臂|手臂|纹身)|(?:纹身|手腕|前臂).{0,4}(?:露出|可见)|(?:visible|exposed|bare|showing|revealing).{0,24}(?:wrist|arm|tattoo)|(?:wrist|forearm|tattoo\w*) (?:is )?(?:visible|exposed|peeking)/i.test(t);
  const hidden=/无纹身|没有纹身|遮住纹身|纹身不可见|(?:no|without|hidden|covered) (?:visible )?tattoos?|tattoos? (?:are |is )?(?:not visible|hidden|covered)/i.test(t)||long&&!rolled&&!exposed;
  return {hidden,rolled,exposed};
}
function armDetails(p,scope,parts,details){
  const t=scope.local,d=p.portraitDetails||{};
  const {hidden,rolled,exposed}=armCovered(t);
  const other=details.filter(r=>r.part!=='tattoo');
  if(hidden)return other;
  const left=/左(?:手|上臂|前臂|小臂|臂)|\bleft (?:wrist|hand|(?:upper )?arm|forearm)/i.test(t);
  const right=/右(?:手|上臂|前臂|小臂|臂)|\bright (?:wrist|hand|(?:upper )?arm|forearm)/i.test(t);
  if(parts.length&&parts.every(k=>['tattoo','hands','clothes'].includes(k))&&left!==right&&
    (d.side==='left'&&right||d.side==='right'&&left))return other;
  const wrist=/手腕|腕部|wrist/i.test(t),upper=/上臂|大臂|upper arm|biceps?/i.test(t);
  const forearm=/前臂|小臂|forearm/i.test(t);
  const explicit=parts.includes('tattoo')||/纹身|刺青|\btattoo/i.test(t);
  if(!explicit&&!rolled&&!exposed&&!/短袖|无袖|\bshort[- ]sleeve|sleeveless/i.test(t))return other;
  if(parts.length&&!parts.some(x=>['scene','body','tattoo','hands','clothes'].includes(x)))return other;
  if(parts.includes('hands')&&!explicit&&!wrist&&!forearm)return other;
  const focus=wrist?'wrist':forearm?'forearm':upper?'upper':rolled?'forearm':'';
  const view=focus&&d[focus]?focus:'';
  const image=view?d[view]:p.detailImages.tattoo;
  if(!image)return other;
  const placement=[d.side?'wearer’s anatomical '+d.side+' arm':'',view==='upper'?'upper arm':view,
    d.top?'top of artwork points toward the '+d.top:''].filter(Boolean).join(', ');
  const ink={role:'detail',part:'tattoo',image,partLabel:view?portraitSlots[view]:'纹身整体',
    direction:'the tattoo artwork'+(placement?' ('+placement+')':'')+'. Keep its orientation, scale and motif order. Show only the fragment on exposed skin. Do not mirror it or print it onto cloth'};
  return parts.includes('hands')?[...other,ink]:[ink,...other];
}
function lowerFaceExtras(p,m,head,detail){
  if(!head||m.fit!=='lower')return [];
  const d=p.portraitDetails||{};
  const looks=['lookA','lookB'].filter(key=>d[key]).map(key=>({
    role:'detail',part:'look',image:d[key],partLabel:portraitSlots[key],
    direction:'overall head-to-shoulder proportions and cloth fit of this same person. Preserve the assigned eye, hair and mask details. Ignore this photo’s expression, outfit, framing and background'
  }));
  return [detail('hair'),...looks].filter(Boolean);
}

// Local choices only. Never infer an identity or a mask from image pixels.
const maskFits={
  lower:['半脸露发','cover the lower face only, leaving hair and forehead visible'],
  hood:['全包头套','cover the hair and head in soft fabric with the reference eye openings'],
  window:['连通眼窗布罩','cover the hair with fabric, keeping a single shared opening across both eyes'],
  shell:['全包硬壳面具','fit the rigid plate to the face under the eyes, keep the hood behind it flexible and the head in proportion']
};
const maskCues=[
  ['健身',/健身|举铁|健身房|\b(?:gym|workout|working out|weightlifting|lifting weights)\b/gi],
  ['开会',/开会|会议|简报|\b(?:meetings?|briefings?|conference room)\b/gi],
  ['格斗',/格斗|带训|搏击|\b(?:sparring|boxing|hand.to.hand combat|combat training)\b/gi],
  ['演习',/演习|演练|\b(?:(?:military|field|combat|training) exercises?|drills?)\b/gi],
  ['任务',/出任务|执行任务|巡逻|\b(?:on (?:a |an )?(?:combat |covert )?mission|on patrol|deployed)\b/gi],
  ['居家',/家里|家中|回家|在家|到家|公寓|卧室|客厅|厨房|\b(?:home|bedroom|living room|apartment|kitchen)\b/gi],
  ['基地',/基地|军营|营区|训练场|靶场|\b(?:(?:military |army |on |at the )base|barracks|training ground|firing range)\b/gi],
  ['外出',/街头|街上|商场|餐厅|咖啡[馆店]|公园|车内|车里|外出|\b(?:outdoors?|street|park|restaurant|cafe|café|car|mall)\b/gi]
];
function cleanMaskLibrary(value,validImage){
  if(!value)return undefined;
  if(!Array.isArray(value.items)||value.items.length>12)throw Error('每人最多保存 12 款面具。');
  const names=new Set();
  const items=value.items.map(item=>{
    const name=String(item?.name||'').normalize('NFKC').trim();
    if(!name||name.length>32||names.has(name.toLowerCase()))throw Error('请给每款面具填写不同的名称，最多 32 字。');
    if(!validImage(item.image))throw Error('请给「'+name+'」添加参考图。');
    if(!Object.hasOwn(maskFits,item.fit))throw Error('请选择佩戴方式。');
    names.add(name.toLowerCase());
    if(item.print&&!validImage(item.print))throw Error('面罩裁剪图格式无效。');
    return {...(item.print?{print:item.print}:{}),name,image:item.image,fit:item.fit,portrait:item.portrait===true,
      scenes:maskCues.map(c=>c[0]).filter(k=>Array.isArray(item.scenes)&&item.scenes.includes(k)),
      words:String(item.words||'').trim().slice(0,200)};
  });
  return {items,mode:['off','fixed','auto','legacy'].includes(value.mode)?value.mode:'auto',
    preferred:Number.isInteger(value.preferred)&&items[value.preferred]?value.preferred:0};
}
function maskSceneFor(scene,subjects,index){
  const text=String(scene||'').normalize('NFKC').replace(/\[\[RR[^\n]*?\]\]/gi,'').split(/(?:\n\n|, )Avoid:/i)[0];
  if(subjects.length<2)return {text,local:text};
  const mentions=subjects.flatMap(({person,profile,cue,sceneRole},i)=>{
    const names=[...referenceNames(person,{[person.id]:profile}),cue?.name,sceneRole,sceneRole==='char'?'main character':''].filter(Boolean);
    return referenceNameMentions(text,names).map(m=>({...m,i}));
  }).sort((a,b)=>a.start-b.start||b.end-a.end);
  const own=[];
  for(const [k,m] of mentions.entries()){
    if(m.i!==index||mentions.some(o=>o.i!==index&&o.start<=m.start&&o.end>=m.end))continue;
    const next=mentions.slice(k+1).find(o=>o.start>=m.end);
    own.push(text.slice(m.end,next?.start));
  }
  return {text,local:own.join(' ')};
}
function maskChoice(lib,scope,parts=[]){
  if(!lib||lib.mode==='legacy'||!lib.items.length&&lib.mode!=='off')return null;
  if(parts.length&&!parts.some(k=>['face','scene','mask'].includes(k)))return null;
  const {text,local}=scope;
  if(lib.mode==='off'||/\b(?:unmasked|barefaced|no mask|without (?:a |his |her )?(?:mask|balaclava)|mask off|takes? off (?:his |her |the )?mask)\b|(?:没戴|未戴|不戴|摘下|取下|脱下|没有)(?:了)?(?:面具|面罩|头套)|素面|露脸无遮挡/i.test(local))
    return {off:true,reason:'不戴面具'};
  const primary=lib.items[lib.preferred]||lib.items[0];
  if(lib.mode==='fixed')return {item:primary,reason:'固定款'};
  const explicit=lib.items.filter(m=>referenceNameMentions(local,[m.name]).length).sort((a,b)=>b.name.length-a.name.length)[0];
  if(explicit)return {item:explicit,reason:'点名选款'};
  const lower=parts.includes('hair')||/露发|露出(?:短发|头发|发顶)|半脸|只遮口鼻|\b(?:neck gaiter|half.mask|hair (?:visible|exposed)|(?:short|blond|textured|messy|dark|brown|crop) hair)\b/i.test(local);
  const full=/全包|全头|包住头发|\b(?:full.head|hair (?:hidden|covered)|no visible hair)\b/i.test(local);
  const candidates=lib.items.filter(m=>full?m.fit!=='lower':!lower||m.fit==='lower');
  if(!candidates.length)return {skip:true,reason:'没有符合头发露出范围的款式'};
  const hits=[];
  function add(item,key,priority,at,end){
    const before=text.slice(Math.max(0,at-32),at),after=text.slice(end,end+18);
    if(/(?:离开|前往|准备去|提到|从|不在|想起|谈到|准备回|回忆|left|leaving|from|heading to|after|not at|talking about)\s*(?:军事|the |a |military )?$/i.test(before)||
       /^(?:结束|之后|完了|后回|回来|\s+(?:is over|ended))/i.test(after))return;
    hits.push({item,reason:key,priority,at});
  }
  for(const item of candidates){
    for(const term of item.words.split(/[,，、;\n；]/).map(v=>v.trim()).filter(Boolean))
      for(const match of referenceNameMentions(text,[term]))add(item,term,3,match.start,match.end);
    for(const [i,[key,re]] of maskCues.entries())if(item.scenes.includes(key))
      for(const match of text.matchAll(re))add(item,key,i<5?2:1,match.index,match.index+match[0].length);
  }
  hits.sort((a,b)=>b.priority-a.priority||b.at-a.at||Number(b.item===primary)-Number(a.item===primary));
  return hits[0]||{item:candidates.includes(primary)?primary:candidates[0],reason:lower&&!full?'露发':full?'全包':'默认款'};
}
function maskReferences(p,scope,parts,portraits,details,limit){
  const lib=p.maskLibrary,choice=maskChoice(lib,scope,parts);
  if(!choice)return null;
  const faces=portraits.filter(r=>!lib.items.some(m=>m.image===r.image)&&r.image!==p.detailImages.mask);
  const remaining=details.filter(r=>r.part!=='mask'&&!lib.items.some(m=>m.image===r.image));
  if(choice.off||choice.skip){
    const refs=[...faces.slice(0,1),...remaining,...faces.slice(1)].slice(0,limit);
    if(!refs.length&&portraits.length&&p.detailImages.eyes&&!lib.items.some(m=>m.image===p.detailImages.eyes))
      refs.push({role:'detail',part:'eyes',image:p.detailImages.eyes});
    if(refs.length)refs[0]={...refs[0],maskNote:choice.reason,maskGuide:choice.off?'Leave the face uncovered. Ignore masks in other reference material.':'Keep the head coverage specified by the scene.'};
    return refs;
  }
  const m=choice.item,head=portraits.length>0;
  const detail=part=>p.detailImages[part]&&!lib.items.some(m=>m.image===p.detailImages[part])?{role:'detail',part,image:p.detailImages[part]}:null;
  const whole=head&&m.portrait,eyes=head&&!whole&&detail('eyes');
  const identity=whole?null:eyes||faces[0];
  const mask={image:!whole&&m.print||m.image,role:whole?(p.referenceMode==='appearance'?'appearance':'identity'):'detail',primary:whole,
    part:'mask',maskNote:m.name+' · '+maskFits[m.fit][0]+'（'+choice.reason+'）',
    maskGuide:'Align the print with the wearer’s nose, jaw and chin through head turns. Preserve seams, edges and pattern scale. For the visible mask, '+maskFits[m.fit][1]+'. '+(whole?'Use this one masked portrait for the entire head, including eye identity. Reconstruct the pose, expression and gaze for this shot.':
      'Use the mask image for its construction and pattern only. Ignore any older face covering in other images. Do not transfer the mask model’s identity.')};
  const extra=remaining.filter(r=>!['eyes','hair'].includes(r.part));
  const print=whole&&m.print?{role:'detail',part:'mask',partLabel:'面罩印花',image:m.print,
    direction:'the same mask’s printed design and edge stitching, aligned to the wearer’s head angle'}:null;
  const lower=lowerFaceExtras(p,m,head,detail);
  const refs=[mask,identity,lower[0],print,...extra.filter(r=>r.part==='tattoo'),...lower.slice(1),...extra.filter(r=>r.part!=='tattoo')].filter(Boolean);
  return refs.filter((r,i)=>refs.findIndex(o=>o.image===r.image)===i).slice(0,limit);
}

function createMaskEditor({draft,el,button,mark,upload,locked,status,refresh}){
  const lib=draft.maskLibrary||{items:[],mode:'auto',preferred:0};
  const box=el('details',null,{class:'rr-slot',id:'rr-masks'});
  const field=(title,element)=>{const wrap=el('label',title,{class:'rr-field',style:'display:block;margin:12px 0 6px'});wrap.append(element);return wrap;};
  const help=text=>el('p',text,{class:'rr-help'});
  const select=(id,choices,value,change)=>{
    const node=el('select',null,{id});
    for(const [k,v] of choices)node.append(el('option',v,{value:k}));
    node.value=String(value);
    node.onchange=()=>change(node.value);return node;
  };
  const picked=el('div'),cards=el('div'),result=el('div',null,{id:'rr-mask-result',role:'status'});
  function dirty(){draft.maskLibrary=lib;mark();result.replaceChildren();}
  const mode=select('rr-mask-mode',[['auto','按场景自动选款'],['fixed','固定使用默认款'],['off','不戴面具'],['legacy','沿用原有部位参考']],lib.mode,v=>{lib.mode=v;dirty();});
  box.append(el('summary','面具库'),help('每人单独设置。未加款式时沿用原有参考。只拍手或纹身时不带面具。'),field('使用方式',mode),picked,cards);
  const source=el('select',null,{id:'rr-mask-source'});
  const originals=[...draft.identityImages];
  originals.forEach((_,i)=>source.append(el('option','人物参考图 '+(i+1),{value:i})));
  if(draft.detailImages.mask){source.append(el('option','原有面罩参考图',{value:originals.length}));originals.push(draft.detailImages.mask);}
  function add(image,portrait){
    if(lib.items.some(item=>item.image===image))return status('这张图已在面具库中。',true);
    if(lib.items.length>=12)return status('每人最多添加 12 款。',true);
    let n=1;while(lib.items.some(m=>m.name==='款式 '+n))n++;
    lib.items.push({image,portrait,name:'款式 '+n,fit:'lower',scenes:[],words:''});
    dirty();draw();cards.lastElementChild.open=true;
  }
  const actions=el('div',null,{class:'rr-actions'});
  if(originals.length){
    box.append(field('从已有参考添加',source));
    actions.append(button('加入面具库',()=>{if(!locked())add(originals[source.value],Number(source.value)<draft.identityImages.length);},{id:'rr-mask-add'}));
  }
  const file=el('input',null,{type:'file',accept:'image/jpeg,image/png,image/webp',id:'rr-mask-file',hidden:''});
  file.onchange=async()=>{const chosen=file.files[0];file.value='';if(chosen&&!locked())await upload(chosen,image=>add(image,false));};
  actions.append(button('上传新款',()=>{if(!locked())file.click();}));
  box.append(actions,file,help('同一场景有多款时优先默认款。自定义词优先于活动，活动优先于地点。请按照片实际情况选择佩戴方式。'));
  function draw(){
    cards.replaceChildren();picked.replaceChildren();
    const options=lib.items.map((m,i)=>[i,m.name]);
    if(options.length)picked.append(field('默认款',select('rr-mask-default',options,lib.preferred,v=>{lib.preferred=Number(v);dirty();})));
    lib.items.forEach((m,i)=>{
      const node=el('details',null,{style:'border-top:1px solid #8883;padding:12px 0;overflow-wrap:anywhere'});
      const summary=el('summary'),label=el('span');
      summary.append(el('img',null,{src:m.image,alt:'',loading:'lazy',style:'width:44px;height:44px;border-radius:10px;object-fit:cover;vertical-align:middle;margin-right:10px'}),label);
      const update=()=>{label.textContent=m.name+' · '+maskFits[m.fit][0];picked.querySelector('select').options[i].textContent=m.name;};
      update();
      const name=el('input',null,{value:m.name,maxlength:32,id:'rr-mask-name-'+i});
      name.oninput=()=>{m.name=name.value;dirty();update();};
      const fit=select('rr-mask-fit-'+i,Object.entries(maskFits).map(([k,v])=>[k,v[0]]),m.fit,v=>{m.fit=v;dirty();update();});
      const portrait=el('input',null,{type:'checkbox',id:'rr-mask-portrait-'+i});portrait.checked=m.portrait;
      portrait.onchange=()=>{m.portrait=portrait.checked;dirty();};
      const whole=el('label',null,{class:'rr-check'});whole.append(portrait,el('span','用这张图参考整个头部和眼睛'));
      node.append(summary,el('img',null,{src:m.image,alt:'面具预览',class:'rr-image',loading:'lazy'}),field('款名',name),field('佩戴方式',fit),whole,
        help('本人戴着面具的照片建议勾选，避免混入旧脸和其他眼睛。只参考款式时优先配眼部图，没有眼部图则搭配一张可用的人物图。'));
      node.append(maskPrintEditor({el,button,m,i,dirty,locked,status}));
      const tags=el('div',null,{style:'display:grid;grid-template-columns:1fr 1fr;gap:4px'});
      for(const [key] of maskCues){
        const tag=el('label',null,{class:'rr-check',style:'margin:0;min-height:36px'});
        const check=el('input',null,{type:'checkbox',value:key});check.checked=m.scenes.includes(key);
        check.onchange=()=>{m.scenes=check.checked?[...m.scenes,key]:m.scenes.filter(x=>x!==key);dirty();};
        tag.append(check,el('span',key));tags.append(tag);
      }
      const words=el('input',null,{value:m.words,maxlength:200,placeholder:'例如 车库，garage'});
      words.oninput=()=>{m.words=words.value;dirty();};
      node.append(el('p','适用场景',{class:'rr-field'}),tags,field('自定义关键词（逗号分隔）',words),
        button('移除此款',()=>{if(locked())return;lib.items.splice(i,1);if(i===lib.preferred)lib.preferred=0;else if(i<lib.preferred)lib.preferred--;dirty();draw();}));
      cards.append(node);
    });
  }
  draw();
  if(draft.identityImages.length){
    const crop=el('details',null,{style:'margin:14px 0'}),photo=el('img',null,{alt:'裁切预览',style:'display:block;width:100%;height:auto'});
    const frame=el('div',null,{style:'position:relative;overflow:hidden;border-radius:12px'}),shade=el('div',null,{style:'position:absolute;bottom:0;left:0;right:0;background:#0a0a12ad;border-top:2px solid white'});
    frame.append(photo,shade);
    const cut=el('input',null,{type:'range',min:10,max:95,value:48,id:'rr-eye-cut'});cut.oninput=()=>shade.style.top=cut.value+'%';cut.oninput();
    const idx=draft.primaryIndices[0]||0;
    photo.src=draft.identityImages[idx];
    crop.append(el('summary','从主图裁出眼部参考'),help('拖动分界线到双眼下方，保留上方区域。只更新眼部参考，原图保留。'),frame,field('保留范围',cut),
      button('使用上方区域',()=>{
        if(locked()||!photo.naturalWidth)return;
        if(draft.detailImages.eyes&&!confirm('替换现有的眼部参考图？'))return;
        const canvas=document.createElement('canvas'),h=photo.naturalHeight*Number(cut.value)/100;
        const scale=Math.min(1,1200/Math.max(photo.naturalWidth,h));
        canvas.width=Math.max(1,Math.round(photo.naturalWidth*scale));canvas.height=Math.max(1,Math.round(h*scale));
        canvas.getContext('2d').drawImage(photo,0,0,photo.naturalWidth,h,0,0,canvas.width,canvas.height);
        draft.detailImages.eyes=canvas.toDataURL('image/jpeg',.94);dirty();refresh();status('已生成眼部参考，请保存参考设置。');
      },{id:'rr-eye-apply'}));
    box.append(crop);
  }
  const scene=el('textarea',null,{rows:2,id:'rr-mask-scene',placeholder:'例如 在基地健身房对镜自拍，露出短发'});
  scene.oninput=()=>result.replaceChildren();
  box.append(field('试选场景',scene),button('试选面具（不生图）',()=>{
    result.replaceChildren();
    if(!scene.value.trim())return result.append(help('先写一句这位人物的场景。'));
    try{
      const clean=cleanMaskLibrary(lib,()=>true);
      const shot=referenceShot(scene.value.trim());
      const parts=referenceExplicitParts(shot.scene);
      const choice=maskChoice(clean,maskSceneFor(shot.scene,[],0),parts.length?parts:shot.shot?.people?.length===1?shot.shot.people[0].parts:[]);
      const item=choice?.item;
      result.append(help(item?item.name+' · '+maskFits[item.fit][0]+' · '+choice.reason:choice?.reason||(parts.length?'局部镜头，不使用面具库':'沿用原有参考')));
      if(item)result.append(el('img',null,{src:item.image,alt:'选中款式',class:'rr-image'}));
    }catch(e){result.append(help(e.message));}
  },{id:'rr-mask-preview'}),result);
  return box;
}

function addPortraitControls({editor,draft,el,button,slot,mark,engine,bridge,person,locked}){
  const d=draft.portraitDetails||={};
  const help=t=>el('p',t,{class:'rr-help'});
  function panel(id,title,description){
    const box=el('details',null,{class:'rr-slot',id:'rr-'+id});
    box.append(el('summary',title),help(description));editor.append(box);return box;
  }
  function menu(box,key,title,options,defaultKey=''){
    const node=el('select',null,{id:'rr-'+key});
    for(const [k,v] of Object.entries(options))node.append(el('option',v,{value:k}));
    node.value=d[key]||defaultKey;
    node.onchange=()=>{d[key]=node.value;mark();};
    box.append(el('label',title,{class:'rr-field',for:node.id}),node);return node;
  }
  const look=panel('looks','露发整体形象（选填）','仅半脸露发款使用。选 1～2 张本人从头顶到肩膀的照片。独立发型图优先，剩余名额按顺序附图。');
  for(const key of ['lookA','lookB'])slot(key,portraitSlots[key],'',d,look);
  const ink=panel('ink','手臂纹身分区（选填）','整体图放在「可见部位参考 → 纹身参考图」。分区图请保持同一朝向。只上传画面里可见的部位，长袖遮住手臂时跳过。');
  menu(ink,'side','本人哪只手臂',{'':'按场景与原图',left:'左臂',right:'右臂'});
  menu(ink,'top','图案上方朝向',{'':'按原图',shoulder:'肩膀',wrist:'手腕'});
  for(const key of ['upper','forearm','wrist'])slot(key,portraitSlots[key],'',d,ink);
  const tone=panel('tones','拍照风格与正负提示词','默认只给线下人物照追加这组词。全局已填的词不必重复。选「沿用原拍法」关闭这组内置词，保留补充词与基础取景。多人照跟随首位匹配人物。');
  const mode=menu(tone,'tone','内置拍法',Object.fromEntries(Object.entries(portraitDirections).map(([k,v])=>[k,v[0]])),'soft');
  const sample=help('');tone.append(sample);
  const copyBox=el('details',null,{id:'rr-mist-copy',style:'margin:12px 0 16px'});
  copyBox.append(el('summary','复制到小手机全局生图（可选）'),
    help('只想给当前人物用，保存本页即可。全局词会影响同一配置的其他照片。请替换原词，插件下方的补充词不用重复填。'));
  const copyStatus=el('p','',{class:'rr-help',role:'status'});
  for(const [i,title] of [[1,'正向'],[2,'负向']]){
    const value=portraitDirections.mist[i];
    const field=el('textarea',null,{readonly:'',rows:3,'aria-label':'轻雾随拍全局'+title+'词',style:'user-select:text;-webkit-user-select:text'});
    field.value=value;
    const row=el('div',null,{style:'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0 6px'});
    row.append(el('strong',title+'提示词'),button('复制',async()=>{
      try{
        await navigator.clipboard.writeText(value);
        copyStatus.textContent='已复制'+title+'词。';
      }catch{
        field.focus();field.select();field.setSelectionRange(0,value.length);
        copyStatus.textContent='已选中'+title+'词，请长按复制。';
      }
    },{id:'rr-copy-mist-'+i,'aria-label':'复制'+title+'词',style:'min-height:38px;padding:6px 16px'}));
    copyBox.append(row,field);
  }
  copyBox.append(copyStatus);tone.append(copyBox);
  const show=()=>{
    const [,pos,neg]=portraitDirections[mode.value];
    copyBox.hidden=mode.value!=='mist';
    copyStatus.textContent='';
    sample.textContent=mode.value==='mist'
      ?'主体对焦，减轻锐化，远景逐渐变柔。保留深色衣料和皮肤纹理，不给画面加白雾。'
      :pos?'正向 · '+pos+'  负向 · '+neg:'已关闭内置词';
  };
  show();mode.addEventListener('change',show);
  for(const [key,label] of [['positive','补充正向提示词'],['negative','补充负向提示词']]){
    const field=el('textarea',null,{id:'rr-'+key,rows:2,maxlength:600,placeholder:key==='positive'?'例如 柔和窗光、自然肤质':'例如 过度磨皮、僵硬眼神'});
    field.value=d[key]||'';field.oninput=()=>{d[key]=field.value;mark();};
    tone.append(el('label',label,{class:'rr-field',for:field.id}),field);
  }
  const online=el('input',null,{type:'checkbox',id:'rr-online-prompt'});online.checked=!!d.online;
  online.onchange=()=>{d.online=online.checked;mark();};
  const opt=el('label',null,{class:'rr-check'});opt.append(online,el('span','线上人物照也追加这组提示词'));tone.append(opt);
  const box=panel('simulate','免费预览本次参考图','假设当前人物已确认出镜。输入场景可试选未保存的设置。仅本地计算，不检查连接，不请求生图。实际以生成记录为准。');
  const scene=el('textarea',null,{id:'rr-preview-scene',rows:2,placeholder:'例如 在健身房对镜自拍，露出短发'});
  const partner=el('select',null,{id:'rr-preview-partner','aria-label':'模拟同框人设'});
  partner.append(el('option','仅当前人物',{value:''}));
  const syncPartner=()=>{
    partner.replaceChildren(partner.options[0]);
    if(person._rrKind==='contact'&&draft.userSource!=='off'){
    for(const u of engine.entities().filter(e=>e._rrKind==='persona'&&(draft.userSource!=='fixed'||String(e.id)===draft.pairedPersonaId)))
      partner.append(el('option','同框 · '+(u.name||u.handle||u.id),{value:u.id}));
  }
    partner.hidden=partner.options.length===1;
  };
  syncPartner();box.append(partner);
  editor.querySelector('#rr-paired-persona')?.addEventListener('change',syncPartner);
  const result=el('div',null,{id:'rr-preview-result',role:'status'});
  let revision=0;
  const clear=()=>{revision++;result.replaceChildren();};
  scene.oninput=partner.onchange=clear;
  box.append(scene,button('模拟提交（不生图）',async()=>{
    if(locked())return;
    clear();const current=revision;
    try{
      if(!scene.value.trim())throw Error('请先输入场景。');
      const {scene:text,shot}=referenceShot(scene.value);
      const subjects=[{profile:engine.cleanProfile(draft),person,sceneRole:person._rrKind==='persona'?'user':'char'}];
      if(partner.value)subjects.push({profile:engine.profile(partner.value),person:engine.find(partner.value),sceneRole:'user'});
      if(subjects.some(s=>!s.profile.enabled||!s.profile.identityImages.length))throw Error('请给每位出镜者启用设置并添加人物图。');
      const chosen=referenceShotSubjects(shot,subjects);
      const parts=chosen.length===1?referenceExplicitParts(text):[];
      if(parts.length)chosen[0].cue={parts};
      const plan=engine.planSubjects(text,chosen,!!bridge.boardMode?.());
      const images=plan.board?[await createRocheReferenceBoard(plan.references),...plan.references.filter(r=>r.role==='style')]:plan.references;
      if(current!==revision)return;
      result.append(el('h3','预计提交 '+images.length+' 张'+(plan.board?' · 双人参考板':''),{class:'rr-title'}));
      for(const ref of plan.references)result.append(help([ref.subjectName,referenceTileLabel(ref,engine)].filter(Boolean).join(' · ')));
      for(const [i,s] of chosen.entries()){
        const local=maskSceneFor(text,chosen,i).local;
        const d=s.profile.portraitDetails||{};
        if((s.profile.detailImages.tattoo||d.wrist||d.upper||d.forearm)&&armCovered(local).hidden)
          result.append(help((s.person.name||s.person.handle)+' · 纹身未入选（衣袖遮挡或明确不可见）'));
      }
      for(const ref of images)result.append(el('img',null,{class:'rr-image',src:ref.image,alt:'预计提交的图片'}));
      if(!images.length)result.append(help('没有匹配的参考图，检查可见部位和面具设置。'));
    }catch(e){if(current===revision)result.append(help(e.message));}
  },{id:'rr-preview-submit'}),result);
  return clear;
}
function referenceTileLabel(ref,engine){
  return ref.maskNote||ref.partLabel||(ref.role==='board'?'双人参考板':ref.role==='detail'?engine.detailSlots[ref.part]+'参考':ref.role==='style'?'画风图':ref.role==='appearance'?'外貌参考':ref.primary?'主参考':'辅助参考');
}
function maskPrintEditor({el,button,m,i,dirty,locked,status}){
  const box=el('details',null,{style:'margin:12px 0'});
  const photo=el('img',null,{src:m.image,alt:'面罩裁剪原图',loading:'lazy',style:'display:block;width:100%;height:auto'});
  const frame=el('div',null,{style:'position:relative;overflow:hidden;border-radius:10px'});
  const outline=el('div',null,{style:'position:absolute;inset:45% 0 0;border:2px solid white;box-shadow:0 0 0 1200px #1119'});
  frame.append(photo,outline);
  const range=el('input',null,{type:'range',min:0,max:90,value:45,id:'rr-print-cut-'+i,style:'width:100%'});
  range.oninput=()=>outline.style.top=range.value+'%';
  const preview=el('img',null,{class:'rr-image',alt:'已裁出的印花'});
  function update(){preview.hidden=!m.print;if(m.print)preview.src=m.print;else preview.removeAttribute('src');}
  update();
  box.append(el('summary','单独裁剪面罩印花'),el('p','拖到印花上沿，保留下方。整头模式会另附裁剪图，只取款式时用裁剪图替代原图。',{class:'rr-help'}),frame,
    el('label','印花上沿',{class:'rr-field',for:range.id}),range,
    button('保留下方印花',()=>{
      if(locked())return;
      if(!photo.naturalWidth)return status('请等原图加载后再裁剪。',true);
      const c=document.createElement('canvas'),y=Math.floor(photo.naturalHeight*range.value/100),h=photo.naturalHeight-y;
      const scale=Math.min(1,1200/Math.max(photo.naturalWidth,h));
      c.width=Math.max(1,Math.round(photo.naturalWidth*scale));c.height=Math.max(1,Math.round(h*scale));
      c.getContext('2d').drawImage(photo,0,y,photo.naturalWidth,h,0,0,c.width,c.height);
      m.print=c.toDataURL('image/jpeg',.95);dirty();update();status('已裁剪，原图保留。请保存参考设置。');
    },{id:'rr-print-save-'+i}),button('移除裁剪图',()=>{if(!locked()){delete m.print;dirty();update();}}),preview);
  return box;
}

/* Native Roche image references. No plugin registration, network interception or API key storage. */
function createRocheReferenceEngine(bridge) {
  const pending = new Map();
  const history = [...(bridge.initialHistory||[])].slice(0,12);
  const listeners = new Set();
  const profileKey = 'rocheImageReferencesV1';
  const clone = value => JSON.parse(JSON.stringify(value));
  const maxIdentityImages = 4;
  const detailSlots=Object.freeze({eyes:'眼部',mask:'面罩',hair:'发型',body:'体态',hands:'手部',tattoo:'纹身',clothes:'服装'});
  const blank = () => ({ enabled: false, identityMode: 'auto', identityImages: [], primaryIndices: [], detailImages:{}, styleImage: '', appearance: '', stylePrompt: '', pairedPersonaId:'', userSource:'auto', referenceMode:'natural', heightCm:0, subjectAliases:'', offlineUnnamedSolo:'auto' });
  const validImage = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(value) && value.length <= 8 * 1024 * 1024;
  function cleanProfile(value) {
    if (!value || typeof value !== 'object') throw new Error('参考设置格式不正确。');
    const result = blank();
    if(value.maskLibrary&&typeof cleanMaskLibrary==='function')result.maskLibrary=cleanMaskLibrary(value.maskLibrary,validImage);
    if(value.portraitDetails&&typeof cleanPortraitDetails==='function'){
      const d=cleanPortraitDetails(value.portraitDetails,validImage);
      if(Object.keys(d).length)result.portraitDetails=d;
    }
    result.enabled = value.enabled === true;
    result.identityMode = value.identityMode === 'always' ? 'always' : 'auto';
    const identities = value.identityImages === undefined ? (value.identityImage ? [value.identityImage] : []) : value.identityImages;
    if (!Array.isArray(identities) || identities.length > maxIdentityImages) throw new Error('每个角色最多保存 4 张人物参考图。');
    if (identities.some(image => !validImage(image))) throw new Error('人物参考图片格式无效或过大，请重新选择 PNG、JPEG 或 WEBP 图片。');
    result.identityImages = [...identities];
    const selected = value.primaryIndices === undefined ? [0] : value.primaryIndices;
    if (!Array.isArray(selected) || selected.some(i => !Number.isInteger(i) || i < 0)) throw new Error('主参考选择格式不正确。');
    result.primaryIndices = [...new Set(selected.filter(i => i < identities.length))].sort((a,b)=>a-b);
    if (identities.length && !result.primaryIndices.length) result.primaryIndices = [0];
    for(const [part,label] of Object.entries(detailSlots)){
      const image=value.detailImages?.[part];
      if(!image)continue;
      if(!validImage(image))throw Error(label+'参考图格式无效或过大。');
      result.detailImages[part]=image;
    }
    for (const key of ['styleImage']) {
      if (value[key] && !validImage(value[key])) throw new Error('参考图片格式无效或过大，请重新选择 PNG、JPEG 或 WEBP 图片。');
      result[key] = value[key] || '';
    }
    for (const key of ['appearance', 'stylePrompt']) result[key] = String(value[key] || '').trim().slice(0, 4000);
    result.pairedPersonaId=String(value.pairedPersonaId||'').trim().slice(0,200);
    // Existing explicit pairs retain their meaning. New profiles follow the
    // persona selected by Roche for the actual generating conversation.
    result.userSource=['auto','fixed','off'].includes(value.userSource)?value.userSource:result.pairedPersonaId?'fixed':'auto';
    result.referenceMode=['natural','faithful','appearance'].includes(value.referenceMode)?value.referenceMode:'natural';
    const height=Number(value.heightCm);
    result.heightCm=Number.isFinite(height)&&height>=80&&height<=250?Math.round(height):0;
    result.subjectAliases=String(value.subjectAliases||'').trim().slice(0,500);
    result.offlineUnnamedSolo=['character','user'].includes(value.offlineUnnamedSolo)?value.offlineUnnamedSolo:'auto';
    return result;
  }
  const entities = () => bridge.entities();
  const find = id => entities().find(item => String(item.id) === String(id));
  function profile(id) { const entity = find(id); return entity?.[profileKey] ? cleanProfile(entity[profileKey]) : blank(); }
  async function save(id, value) {
    const entity = find(id);
    if (!entity) throw new Error('这个角色已不存在，请重新选择。');
    const checked = cleanProfile(value);
    await bridge.save(entity, checked);
    return checked;
  }
  function naturalRules(p) {
    return [
      'Reference photographs describe identity, not camera geometry. Reconstruct a coherent person in the new scene. Do not use the cropped head size, camera distance, lens distortion or outfit in a reference as the scale or clothing template. Keep realistic anatomical head-to-body proportions and continuous neck, shoulders and torso; no enlarged head or miniature body.',
      'Clothing, accessories, hairstyle arrangement, pose, expression, gaze, camera angle and lighting follow the CURRENT SCENE. If clothing is unspecified, choose a plausible outfit for the activity and weather rather than automatically repeating the reference outfit. Retain distinctive physical traits and any explicitly required mask design. Render the mask in the new angle and fabric folds, not as a flat pasted image.',
      p.referenceMode==='faithful'?'Stay close to the shared facial structure and distinguishing details across the references, while rendering a new expression and pose.':'Use shared identity cues across the references. Allow relaxed facial muscles, subtle asymmetry, natural blinking and scene-appropriate emotion; avoid a frozen reference expression or identical head angle in every image.',
      p.heightCm?'Subject height: '+p.heightCm+' cm. Use this as an approximate body-height cue, not a pixel measurement of the head.':''
    ].filter(Boolean).join(' ');
  }
  function appearanceRules(p) {
    return [
      'Use the attached photographs as loose guides to recognizable features such as face shape, complexion and distinctive marks. Draw the face afresh at the angle, distance and scale of the current shot.',
      'Use the current scene for expression, gaze, head angle, pose, clothing and lighting. Where the scene leaves these open, choose a gaze and a brief facial reaction appropriate to the action. Keep candid or partially hidden faces when the scene calls for them.',
      'Headwear and hair visibility follow the scene. Where hair is exposed, use the images that actually show the subject’s hair and forehead. A covering in another reference is an alternative styling of the same person.',
      p.heightCm?'Approximate subject height: '+p.heightCm+' cm.':''
    ].filter(Boolean).join(' ');
  }
  const hasFace=refs=>refs.some(ref=>ref.role==='identity'||ref.role==='appearance');
  function personImages(profile,cue,limit,prioritize,scope){
    const parts=cue?.parts||[];
    const face=!parts.length||parts.includes('scene')||parts.includes('face');
    const indices=profile.identityImages.map((_,i)=>i);
    const primary=[...profile.primaryIndices,...indices.filter(i=>!profile.primaryIndices.includes(i))];
    const portraits=(face?(prioritize||parts.length?primary:indices):[]).map(i=>({
      image:profile.identityImages[i],role:profile.referenceMode==='appearance'?'appearance':'identity',primary:profile.primaryIndices.includes(i)
    }));
    let details=parts.filter(part=>profile.detailImages[part]).map(part=>({image:profile.detailImages[part],role:'detail',part}));
    if(scope&&typeof armDetails==='function')details=armDetails(profile,scope,parts,details);
    if(face&&scope&&profile.detailImages.hair&&!parts.includes('hair')&&
      /露发|露出.{0,3}头发|\b(?:short|long|blond|messy|dark|brown|curly|visible) hair\b|\bhair (?:visible|exposed)/i.test(scope.local)&&
      !/全包|全头|包住头发|头发遮住|\b(?:full.head|hair (?:hidden|covered)|no visible hair)\b/i.test(scope.local))
      details.push({role:'detail',part:'hair',image:profile.detailImages.hair});
    const hair=details.find(ref=>ref.part==='hair');
    if(hair)details=[hair,...details.filter(ref=>ref!==hair)];
    if(profile.maskLibrary&&scope){
      const chosen=maskReferences(profile,scope,parts,portraits,details,limit);
      if(chosen)return chosen;
    }
    // Visible hair needs either its own reference or a second portrait when the
    // first portrait may be a full hood. Keep small accessory details after it.
    const leadingPortraits=parts.includes('hair')&&!hair&&!details.some(r=>r.part==='tattoo')?2:1;
    const selection=[...portraits.slice(0,leadingPortraits),...details,...portraits.slice(leadingPortraits)];
    return selection.slice(0,limit);
  }
  function detailRule(part){
    return {
      eyes:'eye shape, brows and iris color; follow the scene for eyelids, gaze and expression',
      mask:'mask construction, coverage and pattern fitted to the current face when worn',
      hair:'this wearer’s hair cut, colour, roots and texture. Ignore hair in other photos unless the scene requests a change. Do not borrow facial features from the hair image',
      body:'body proportions and build in the current pose',
      hands:'visible hand features and proportions in the current gesture',
      tattoo:'the existing tattoo motif and anatomical placement on visible skin',
      clothes:'clothing details where the current scene calls for them'
    }[part];
  }
  const detailDirection=ref=>'Use this image only for '+(ref.direction||detailRule(ref.part))+'. Keep the requested crop and use the scene for the remaining features.';
  function options(id, prompt, legacy) {
    const entity = find(id);
    if (!entity || !Object.prototype.hasOwnProperty.call(entity, profileKey)) return legacy;
    return { ...legacy, rocheReferenceProfile: cleanProfile(entity[profileKey]), faceLockEntityId: entity.id,
      faceLockTargetName: entity.handle || entity.name || '该角色' };
  }
  function plan(prompt, config, artist, opts = {}) {
    let references = [], appearance = '', style = '', skipped = false;
    const p = opts.rocheReferenceProfile ? cleanProfile(opts.rocheReferenceProfile) : null;
    const appearanceOnly = p?.referenceMode === 'appearance';
    if (p) {
      if (p.enabled) {
        const useIdentity = p.identityMode === 'always' || bridge.identityAllowed(prompt, opts.faceLockEntityId);
        if (useIdentity) references.push(...personImages(p,opts.cue,maxIdentityImages,false,
          typeof maskSceneFor==='function'?maskSceneFor(opts.maskScene||prompt,[],0):null));
        if (useIdentity) appearance = p.appearance || '';
        skipped = !useIdentity && Boolean(p.identityImages.length || p.appearance);
        if (p.styleImage) references.push({ image: p.styleImage, role: 'style' });
        style = p.stylePrompt || '';
      }
    } else {
      references = (opts.referenceImages || []).map(item => ({ image: typeof item === 'string' ? item : item.image, role: 'identity' }));
    }
    if (references.length > maxIdentityImages + 1) throw new Error('此版本最多提交 4 张人物图和 1 张画风图。');
    for (const ref of references) if (!validImage(ref.image)) throw new Error('参考图无法读取；已停止生成，请重新选择图片。');
    const hasPersonReferences = hasFace(references);
    const subjectName=String(opts.faceLockTargetName || 'the intended main subject').slice(0,160);
    const instructions = references.map((ref, i) => {
      if(ref.role==='style')return `Reference image ${i + 1} is ONLY a visual style reference: use its rendering style, palette, lighting and texture. Do not copy its person's face, objects or composition unless requested.`;
      if(ref.role==='detail')return `Reference image ${i + 1} for ${subjectName}: ${detailDirection(ref)}`;
      const purpose=ref.role==='appearance'?'loose appearance guide':ref.primary!==false?'PRIMARY identity reference':'SUPPLEMENTARY detail reference';
      return `Reference image ${i + 1}: ${purpose} for ${subjectName}.`;
    });
    if (hasPersonReferences && !appearanceOnly) instructions.push('All identity references show the SAME person in different views or states, not separate characters. The PRIMARY references jointly define the identity: use their shared facial structure, age range, skin tone and distinctive marks. No single first image overrides the other PRIMARY images. Use SUPPLEMENTARY references for compatible details; do not blend incompatible faces or mask designs. Preserve the recognizable mask design when that mask is worn, but render it anew with perspective, fabric folds and lighting appropriate to the scene. Different hoods, head coverings and exposed-hair states are alternatives: follow the current scene, never combine them into one impossible outfit. Keep identity stable while allowing natural changes in expression, gaze, head angle, hair arrangement, body pose, framing and illumination. Do not paste or trace the reference head or repeat its fixed expression and composition. Follow explicit scene instructions for clothing and whether the face is covered. Do not copy this identity onto other people.');
    if(appearance)instructions.push((opts.cue?'Appearance of the subject’s visible parts only: ':'Stable appearance of the referenced subject: ')+appearance);
    for(const [i,ref] of references.entries())if(ref.maskGuide)instructions.push('Image '+(i+1)+' for '+subjectName+': '+ref.maskGuide);
    if (hasPersonReferences) instructions.push(appearanceOnly ? appearanceRules(p) : naturalRules(p||blank()));
    if (style) instructions.push('Preferred visual style: ' + style);
    const content = opts.cue || hasPersonReferences && appearanceOnly
      ? ['CURRENT SCENE:\n'+prompt,...instructions,config.oaiDefaultPositivePrompt,artist]
      : [...instructions,config.oaiDefaultPositivePrompt,artist,prompt];
    const text = [...content,
      config.oaiDefaultNegativePrompt ? 'Avoid: ' + config.oaiDefaultNegativePrompt : ''].filter(Boolean).join('\n\n');
    return { references, prompt: text, skipped };
  }
  function notify(record) {
    bridge.persistHistory?.(history);
    for (const listener of listeners) { try { listener(history); } catch (_) {} }
    if (record.state === 'failed') bridge.notify?.(record.message);
  }
  function planSubjects(scene, subjects, useBoard=false, maskScene=scene) {
    if(!Array.isArray(subjects)||!subjects.length||subjects.length>4)throw Error('只能为已确认的最多四位出镜人物使用参考图。');
    if(subjects.length===1){
      const s=subjects[0],result=plan(scene,{},'',{maskScene,cue:s.cue,rocheReferenceProfile:{...s.profile,identityMode:'always'},faceLockTargetName:(s.sceneRole==='char'?'main character / ':s.sceneRole==='user'?'user / ':'')+(s.person.name||s.person.handle)});
      result.references=result.references.map(r=>r.role!=='style'?{...r,subjectId:String(s.person.id),subjectName:s.person.name||s.person.handle}:r);return result;
    }
    const references=[],instructions=[];
    const includesAppearance=subjects.some(({profile})=>profile.referenceMode==='appearance');
    const selections=subjects.map((subject,index)=>{
      const p=cleanProfile(subject.profile);
      if(!p.enabled||!p.identityImages.length)throw Error('有出镜人物未启用参考或没有人物图。');
      return {subject,p,refs:personImages(p,subject.cue,useBoard&&subjects.length===2?maxIdentityImages:Math.floor(maxIdentityImages/subjects.length),true,
        typeof maskSceneFor==='function'?maskSceneFor(maskScene,subjects,index):null)};
    });
    const board=Boolean(useBoard&&selections.length===2&&selections.every(({refs})=>refs.length));
    // Extra board space is for labelled details, not more competing portraits.
    if(useBoard&&subjects.length===2)for(const s of selections)
      s.refs=s.refs.filter((r,i)=>i<2||board&&r.role==='detail');
    if(board)instructions.push('The first attachment is a reference board. Read the numbered tiles in each named column as that person’s references. Generate a single scene using the written camera angle, framing and proportions.');
    for(const [index,{subject,p,refs}] of selections.entries()){
      const name=subject.person.name||subject.person.handle||subject.person.id;
      const appearanceOnly=p.referenceMode==='appearance';
      const imageNumbers=[];
      const detailInstructions=[];
      for(const ref of refs){
        references.push({...ref,subjectId:String(subject.person.id),subjectName:name});
        if(ref.maskGuide)detailInstructions.push((board?'Tile ':'Image ')+references.length+' for '+name+': '+ref.maskGuide);
        if(ref.role==='detail')detailInstructions.push(`Reference ${board?'tile':'image'} ${references.length} for ${name}: ${detailDirection(ref)}`);
        else imageNumbers.push(references.length);
      }
      const guidance=appearanceOnly?'Use these photos as loose appearance guides.':"Preserve this person's facial proportions, eye shape, nose, skin tone, age and individual features.";
      const faceGuide=imageNumbers.length?`Reference ${board?'tiles':'images'} ${imageNumbers.join(', ')} belong ONLY to this person. ${guidance}`:'';
      instructions.push([`PERSON ${index+1}: ${name}.${subject.sceneRole?' Scene role: '+(subject.sceneRole==='char'?'main character':'user')+'.':''}`,faceGuide,p.appearance?'Appearance for this person’s visible parts only: '+p.appearance:''].filter(Boolean).join(' '));
      if(imageNumbers.length)instructions.push('For PERSON '+(index+1)+' only: '+(appearanceOnly?appearanceRules(p):naturalRules(p)));
      instructions.push(...detailInstructions);
    }
    instructions.push('Keep each numbered face, mask print, hairstyle and tattoo exclusively with its named wearer. A detail image cannot introduce another person or change the action.');
    const style=cleanProfile(subjects[0].profile);
    if(style.styleImage){references.push({image:style.styleImage,role:'style'});instructions.push(`Reference image ${board?2:references.length} is style only. It adds no person to the shot.`);}
    instructions.push(includesAppearance||selections.some(({refs})=>!hasFace(refs))
      ? 'Each numbered group of photos belongs to one person. Keep all people distinct and use each reference group only for its assigned person. Other people described in the scene remain in the shot with their own appearance.'
      : (subjects.length===2?'These are TWO DIFFERENT people.':'These are distinct people with separately numbered references.')+' Never blend their faces, swap their identities, or apply one person\'s mask, hairstyle, facial structure or nationality-related appearance cues to another. Within each person\'s reference group the images show the same identity. Other people described in the current scene must remain present and visually distinct, without copying any reference identity. Render new poses and expressions for the scene; do not paste reference heads. Keep the user\'s own facial features instead of making them resemble another character.');
    instructions.push('Place all people in one consistent camera and perspective. Their relative apparent size must follow their body sizes, distance from the camera, posture and perspective in the CURRENT SCENE, not the different crops of their separate reference photos. Keep each head proportional to its own body; do not enlarge one person\'s head just because their reference is a close-up. Do not force heads to identical sizes or assume body size from gender.');
    if(style.stylePrompt)instructions.push('Visual style: '+style.stylePrompt);
    const currentScene='CURRENT SCENE:\n'+scene;
    return {references,board,prompt:(includesAppearance||subjects.some(s=>s.cue)?[currentScene,...instructions]:[...instructions,currentScene]).join('\n\n'),skipped:false};
  }
  function recordFor(config, opts, plan) {
    const record = { time: Date.now(), entity: opts.faceLockTargetName || '生图', count: plan.references.length,
      mode: plan.references.length ? '带参考图' : '纯文字', skipped: plan.skipped, state: 'running',
      model: String(config.oaiModel || ''), message: '' };
    history.unshift(record); history.splice(12); notify(record); return record;
  }
  // Only simultaneous identical requests are coalesced; completed requests are never replayed from a cache.
  function fingerprint(value) { let h = 2166136261; for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619); return (h >>> 0).toString(16); }
  async function generate(prompt, config, artist, opts = {}) {
    const endpoint = String(config.oaiEndpoint || bridge.defaultEndpoint || '').trim().replace(/\/+$/, '').replace(/\/images\/(?:generations|edits)$/, '');
    const model = String(config.oaiModel || bridge.defaultModel || '').trim();
    if (!/^https?:\/\//i.test(endpoint)) throw new Error('请填写完整的生图接口地址，例如 https://你的站点/v1。');
    if (!String(config.oaiApiKey || '').trim()) throw new Error('请先填写生图 API Key。');
    const resultPlan = plan(prompt, config, artist, opts);
    if(typeof portraitPrompt==='function'&&resultPlan.references.some(r=>r.role!=='style'))
      resultPlan.prompt=portraitPrompt(resultPlan.prompt,opts.rocheReferenceProfile,'offline',resultPlan.references);
    const size = bridge.size(config.resolution, model);
    const field = config.oaiReferenceImageField === 'image[]' ? 'image[]' : 'image';
    const signature = JSON.stringify([endpoint, model, size, field, config.oaiApiKey, resultPlan]);
    const hash = fingerprint(signature);
    const running = pending.get(hash);
    if (running && running.signature === signature) return running.promise;
    const record = recordFor(config, opts, resultPlan);
    const promise = (async () => {
      try {
        const key = bridge.apiKey(config.oaiApiKey);
        let body, headers = { Authorization: 'Bearer ' + key };
        if (resultPlan.references.length) {
          body = new FormData();
          body.append('model', model); body.append('prompt', resultPlan.prompt); body.append('size', size); body.append('n', '1');
          resultPlan.references.forEach((ref, index) => {
            const blob = bridge.blob(ref.image), ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
            body.append(field, blob, `reference-${index + 1}-${ref.role}.${ext}`);
          });
        } else {
          const special = bridge.specialModel?.(endpoint, model);
          const payload = special ? { model, prompt: resultPlan.prompt, image_size: size, batch_size: 1, num_inference_steps: config.steps || 20 }
            : { model, prompt: resultPlan.prompt, size, n: 1 };
          if (special && config.oaiDefaultNegativePrompt) payload.negative_prompt = config.oaiDefaultNegativePrompt;
          if (special && /qwen/i.test(model)) payload.cfg = config.scale || 4;
          if (special && /kolors/i.test(model)) payload.guidance_scale = config.scale || 7.5;
          if (/dall-e/i.test(model)) payload.response_format = 'b64_json';
          body = JSON.stringify(payload); headers['Content-Type'] = 'application/json';
        }
        const proxy = { ...bridge.proxy(config), fallbackToDirect: false };
        const response = await bridge.fetch(endpoint + (resultPlan.references.length ? '/images/edits' : '/images/generations'), { method: 'POST', headers, body }, proxy);
        if (!response.ok) throw new Error(`接口返回 ${response.status}。${resultPlan.references.length ? '请检查模型是否支持参考图、图片字段格式及接口权限。' : '请检查模型、额度及接口设置。'}`);
        let data;
        try { data = await response.json(); } catch (_) { throw new Error('接口没有返回可识别的图片结果。'); }
        const image = await bridge.pick(data, proxy);
        if (!image) throw new Error('接口未返回可读取的图片；如站点使用异步任务接口，需要另行适配。');
        record.state = 'done'; record.message = record.count ? `已完成，提交了 ${record.count} 张参考图。` : '已完成，纯文字生成。';
        notify(record); return image;
      } catch (error) {
        record.state = 'failed';
        const known = error instanceof Error ? error.message : '';
        // Do not display response bodies or headers, which may echo provider credentials or private prompts.
        const safe = /^(接口返回 \d+|接口没有|接口未返回)/.test(known) ? known : '连接中断或图片读取失败，服务端可能仍在处理，请先查看站点记录。';
        record.message = (record.count ? '参考图生成失败：' : '生图失败：') + safe + ' 未自动重试，也未切换为纯文字生成。';
        notify(record); throw new Error(record.message);
      }
    })();
    pending.set(hash, { signature, promise });
    try { return await promise; } finally { if (pending.get(hash)?.promise === promise) pending.delete(hash); }
  }
  return { profileKey, maxIdentityImages, detailSlots, blank, validImage, cleanProfile, entities, find, profile, save, options, plan, planSubjects, generate, history,
    report(record) { if (!history.includes(record)) { history.unshift(record); history.splice(12); } notify(record); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    exportProfiles() { return { format: 'roche-native-image-references', version: bridge.exportPresetLibraries?4:3, profiles: entities().filter(e => e[profileKey]).map(e => ({ id: e.id, name: e.handle || e.name || '', profile: cleanProfile(e[profileKey]) })),...(bridge.exportPresetLibraries?{presetLibraries:bridge.exportPresetLibraries()}:{}) }; },
    async importProfiles(data) {
      if (data?.format !== 'roche-native-image-references' || ![1, 2, 3, 4].includes(data.version) || !Array.isArray(data.profiles) || data.profiles.length > 500) throw new Error('这不是本功能导出的参考设置文件。');
      const presetGroups=bridge.preparePresetImport?bridge.preparePresetImport(data.presetLibraries):[];
      const items = data.profiles.filter(item => find(item.id)).map(item => ({ id: item.id, profile: cleanProfile(item.profile) }));
      for (const item of items) await save(item.id, item.profile);
      const presetsSaved=bridge.importPresetLibraries?await bridge.importPresetLibraries(presetGroups):0;
      return { saved: items.length, skipped: data.profiles.length - items.length,presetsSaved };
    }
  };
}

function createRocheReferenceUI(engine, bridge) {
  let active = null, closeActive=null;
  const css = `
  .rr-overlay{position:fixed;inset:0;z-index:2147483500;background:#14141670;display:flex;align-items:center;justify-content:center;padding:24px;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#171719;box-sizing:border-box;color-scheme:light}
  .rr-panel{background:#fff;width:100%;max-width:620px;max-height:calc(100dvh - 48px);border-radius:24px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 80px #0003}
  .rr-panel *{box-sizing:border-box}.rr-head{padding:20px 24px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #ededf0;background:#fff;flex-shrink:0}.rr-head h2{margin:0;font-size:20px;font-weight:700;color:#171719;line-height:1.3}
  .rr-body{padding:8px 24px 24px;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-color:#c9c9ce transparent;scrollbar-width:thin}.rr-section{background:#f7f7f9;border:0;border-radius:16px;padding:18px;margin-bottom:16px}.rr-title{font-size:16px;font-weight:650;margin:0 0 8px}.rr-help{font-size:13px;line-height:1.6;color:#66666e;margin:8px 0 12px;overflow-wrap:anywhere}.rr-intro{margin:10px 0 20px}.rr-field{display:block;margin:18px 0 8px;font-size:14px;font-weight:600}
  .rr-panel input:not([type=checkbox]),.rr-panel select,.rr-panel textarea{width:100%;background:#fff;color:#171719;border:1px solid #e5e5e9;border-radius:12px;padding:12px;font:inherit;font-size:16px;min-height:46px;caret-color:#171719}.rr-panel input::placeholder,.rr-panel textarea::placeholder{color:#717179;opacity:1}.rr-panel textarea{resize:vertical;min-height:86px}.rr-panel input[type=checkbox]{width:20px;height:20px;accent-color:#171719;flex-shrink:0}.rr-check{display:flex;align-items:center;gap:10px;margin:0 0 8px;font-weight:600}.rr-panel button{font:inherit;cursor:pointer;min-height:44px;border-radius:999px;padding:10px 16px;border:0;color:#171719;background:#fff;touch-action:manipulation}.rr-panel button:disabled{color:#787880;background:#ededf0;cursor:default}.rr-panel button:focus-visible,.rr-panel input:focus-visible,.rr-panel select:focus-visible,.rr-panel textarea:focus-visible,.rr-panel summary:focus-visible{outline:2px solid #36363b;outline-offset:3px}.rr-panel .rr-primary{background:#0a0a0b;color:#fff}.rr-panel .rr-primary:disabled{background:#ededf0;color:#787880}.rr-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.rr-image{width:100%;max-height:180px;object-fit:contain;border-radius:12px;background:#ebebee;display:block;margin:10px 0}.rr-image[hidden]{display:none}.rr-reference-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0}.rr-identity-item{min-width:0}.rr-reference-grid .rr-image{height:160px;margin:0 0 8px;object-fit:contain;background:#eaeaee}.rr-reference-grid .rr-actions{gap:5px;flex-wrap:nowrap}.rr-reference-grid button{font-size:12px;padding:8px 9px;min-height:44px;flex:1;white-space:nowrap}.rr-reference-grid button[aria-pressed=true]{background:#171719;color:#fff}.rr-slot{border-top:1px solid #e5e5e9;padding-top:18px;margin-top:22px}.rr-status{white-space:pre-wrap;font-size:13px;color:#55555e;padding-top:4px;overflow-wrap:anywhere}.rr-status:empty{display:none}.rr-status[data-error=true]{color:#a12726}.rr-foot{background:#fff;border-top:1px solid #ededf0;padding:14px 24px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0}.rr-foot small{color:#66666e;font-size:12px}.rr-log{font-size:13px;padding:12px 0;border-bottom:1px solid #e5e5e9;overflow-wrap:anywhere}.rr-panel details>summary{cursor:pointer;font-weight:600;min-height:32px;line-height:32px}.rr-panel details:not([open])>summary{min-height:44px;line-height:44px}.rr-panel .rr-hidden{display:none}.rr-panel input[type=file]{font-size:13px;margin:12px 0 8px;padding:8px}.rr-panel ::selection{background:#dedee5;color:#111}.rr-panel input[type=file]::file-selector-button{border:0;background:#eeeeF1;border-radius:999px;color:#171719;padding:7px 11px;margin-right:8px}
  @media(hover:hover){.rr-panel button:not(:disabled):hover{filter:brightness(.96)}}
  .rr-panel select{appearance:none;-webkit-appearance:none;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24'%3E%3Cpath d='m7 10 5 5 5-5' fill='none' stroke='%2366666e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 12px center;padding-right:38px}
  .rr-panel:focus{outline:none}
  @media(max-width:600px){.rr-overlay{padding:0;align-items:stretch}.rr-panel{max-height:100dvh;height:100dvh;border-radius:0}.rr-head{padding:calc(14px + env(safe-area-inset-top,0px)) 20px 14px}.rr-foot{padding:12px 20px calc(12px + env(safe-area-inset-bottom,0px))}.rr-body{padding:6px 20px 20px}.rr-section{padding:16px}.rr-reference-grid .rr-image{height:148px}}
  `;
  function el(tag, text, attrs = {}) { const node = document.createElement(tag); if (text != null) node.textContent = text; for (const [key, value] of Object.entries(attrs)) { if (key === 'class') node.className = value; else node.setAttribute(key, value); } return node; }
  function button(text, action, attrs = {}) { const b = el('button', text, { type: 'button', ...attrs }); b.addEventListener('click', action); return b; }
  async function readImage(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('请选择 PNG、JPEG 或 WEBP 图片。');
    if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MB，请先缩小再选择。');
    const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('文件读取失败。')); reader.readAsDataURL(file); });
    {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('图片读取失败。')); image.src = url; });
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('浏览器无法处理图片。');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
      if (!engine.validImage(data)) throw new Error('处理后的图片仍过大，请换一张更小的图片。');
      return data;
    }
  }
  function open(config, preferredId) {
    if (active) { active.focus(); return; }
    if (!document.getElementById('roche-reference-style')) { const style = el('style', css, { id: 'roche-reference-style' }); document.head.append(style); }
    const overlay = el('div', null, { class: 'rr-overlay' }), panel = el('section', null, { class: 'rr-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rr-heading', tabindex: '-1' });
    const previousFocus = document.activeElement, previousOverflow = document.body.style.overflow;
    let dirty = false, busy = false, uploading = 0, selectedId = '', draft = engine.blank();
    const head = el('header', null, { class: 'rr-head' }), body = el('div', null, { class: 'rr-body' }), footer = el('footer', null, { class: 'rr-foot' });
    const status = el('div', '', { class: 'rr-status', role: 'status', 'aria-live': 'polite' });
    const setStatus = (text, error = false) => { status.textContent = text; status.dataset.error = String(error); };
    function detach(){unsubscribe();overlay.remove();active=null;closeActive=null;document.body.style.overflow=previousOverflow;previousFocus?.focus?.();}
    function close() { if (busy || uploading) { setStatus('正在处理，请稍候再关闭。'); return; } if (dirty && !confirm('有未保存的参考设置，确定关闭吗？')) return; detach(); }
    closeActive=detach;
    head.append(el('h2', '人物与画风参考', { id: 'rr-heading' }), button('关闭', close, { 'aria-label': '关闭参考设置' }));
    body.append(el('p', bridge.pluginMode ? '长相跟随参考，穿着与神态跟随场景。' : '线上、线下共用人物参考。', { class: 'rr-help rr-intro' }));
    if(bridge.photoStyles&&bridge.savePhotoStyle){
      const box=el('div',null,{class:'rr-section'});
      const select=el('select',null,{id:'rr-photo-style','aria-describedby':'rr-photo-style-hint'});
      for(const [value,style] of Object.entries(bridge.photoStyles))select.append(el('option',style.label,{value}));
      select.value=bridge.photoStyle();
      const hint=el('p',bridge.photoStyles[select.value].hint,{class:'rr-help',id:'rr-photo-style-hint',role:'status'});
      select.addEventListener('change',async()=>{
        select.disabled=true;
        try{await bridge.savePhotoStyle(select.value);hint.textContent=bridge.photoStyles[select.value].hint;}
        catch{select.value=bridge.photoStyle();hint.textContent='拍法未保存，请重试。';}
        finally{select.disabled=false;}
      });
      box.append(el('label','线上拍法',{class:'rr-title',for:'rr-photo-style',style:'display:block'}),select,hint);
      body.append(box);
    }
    if(bridge.saveProtection){
      const protectionBox=el('details',null,{class:'rr-section'}),label=el('label',null,{class:'rr-check'}),check=el('input',null,{type:'checkbox',id:'rr-protection'});
      check.checked=bridge.protection();label.append(check,el('span','参考保护：绑定或请求异常时先暂停'));
      const note=el('p','绑定丢失、参考图损坏或请求来源冲突时先暂停。已绑定 user 的线下对话会自动区分出镜人物；明确无人或仅其他人物时可不带人物参考生成。不会因接口失败自动改成无参考图重试。仅覆盖经过本页的受支持请求；提交参考也不能保证人物完全一致。',{class:'rr-help'});
      const state=el('p',bridge.connectionStatus?.()||'',{class:'rr-help',role:'status'});
      check.addEventListener('change',async()=>{const value=check.checked;check.disabled=true;try{await bridge.saveProtection(value);state.textContent=value?'参考保护已开启。':'参考保护已关闭，未匹配参考的请求将按原生方式生成。';}catch{check.checked=bridge.protection();state.textContent='设置未保存，请重试。';}finally{check.disabled=false;}});
      protectionBox.append(el('summary','参考保护'),label,note,state);
      // Keep exceptional configuration below the main editing task.
      body.append(protectionBox);
    }
    if(bridge.saveBoardMode){
      const box=el('div',null,{class:'rr-section'}),mode=el('select',null,{id:'rr-board-mode'});
      mode.append(el('option','逐张提交',{value:'separate'}),el('option','双人参考板',{value:'board'}));
      mode.value=bridge.boardMode()?'board':'separate';
      mode.addEventListener('change',async()=>{
        mode.disabled=true;
        try{await bridge.saveBoardMode(mode.value==='board');clearSimulation?.();}
        catch{mode.value=bridge.boardMode()?'board':'separate';setStatus('提交方式未保存，请重试。',true);}
        finally{mode.disabled=false;}
      });
      box.append(el('label','双人参考提交方式',{class:'rr-field',for:'rr-board-mode'}),mode,el('p','两位出镜者都有可用参考时，可以合成一张按人分栏的参考板。',{class:'rr-help'}));
      body.append(box);
    }
    const targetBox = el('div', null, { class: 'rr-section' }), target = el('select', null, { id: 'rr-target', 'aria-label': '选择角色或身份' });
    const list = engine.entities();
    for (const entity of list) target.append(el('option', (entity._rrKind === 'persona' ? '我的人设 · ' : '角色 · ') + (entity.handle || entity.name || entity.id), { value: entity.id }));
    if (preferredId && list.some(e => String(e.id) === String(preferredId))) target.value = preferredId;
    targetBox.append(el('label', '为谁设置', { class: 'rr-field', for: 'rr-target' }), target); body.append(targetBox);
    const presetsBox=el('details',null,{class:'rr-section',id:'rr-presets'}),presetSelect=el('select',null,{id:'rr-preset','aria-label':'参考预设'}),presetName=el('input',null,{id:'rr-preset-name',type:'text',maxlength:'80',placeholder:'给这套参考起个名字'}),presetInfo=el('p','',{class:'rr-help'});
    let selectedPresetId='';const presetButtons=[];
    const currentPresetInfo=el('p','',{class:'rr-help',id:'rr-current-preset'});
    function matchingPresets(){
      if(!bridge.presets||!selectedId)return [];
      const saved=JSON.stringify(engine.cleanProfile(engine.profile(selectedId)));
      return bridge.presets.list(selectedId).filter(item=>JSON.stringify(engine.cleanProfile(item.profile))===saved);
    }
    function restorePresetSelection(){
      const matches=matchingPresets();selectedPresetId=matches.length===1?matches[0].id:'';
      presetName.value=matches.length===1?matches[0].name:'';
    }
    function drawPresets(){
      if(!bridge.presets)return;
      const items=bridge.presets.list(selectedId);presetSelect.replaceChildren(el('option','选择已保存的预设',{value:''}));
      for(const item of items)presetSelect.append(el('option',item.name,{value:item.id}));
      if(!items.some(p=>p.id===selectedPresetId))selectedPresetId='';presetSelect.value=selectedPresetId;
      const chosen=items.find(p=>p.id===selectedPresetId);
      const saved=engine.profile(selectedId),matches=matchingPresets();
      currentPresetInfo.textContent=!saved.enabled?'当前参考设置：未启用。':matches.length?`当前已保存设置：与「${matches.map(p=>p.name).join('」「')}」一致。`:'当前已保存设置：自定义配置，与已存预设不同。';
      if(saved.enabled)currentPresetInfo.textContent+=` ${saved.identityImages.length} 张人物图${saved.styleImage?' + 1 张画风图':''}。`;
      if(dirty)currentPresetInfo.textContent+=' 下方有未保存的修改，尚未用于生图。';
      const binding=bridge.bindingStatus?.(selectedId);if(binding)currentPresetInfo.textContent+=' '+binding;
      presetInfo.textContent=chosen?`${chosen.profile.identityImages.length} 张人物图 · ${chosen.profile.primaryIndices.length} 张主参考${chosen.profile.styleImage?' · 含画风图':''}。点击「套用并保存」切换整套设置。`:`此角色已保存 ${items.length} / ${bridge.presets.maxPresets} 个预设。选择预设不会立即切换；保存新预设也不会覆盖当前生图设置。`;
      presetButtons.forEach(b=>b.disabled=busy||(!selectedPresetId&&b.dataset.needsPreset==='true'));
    }
    async function presetTask(action){
      if(busy||uploading||!selectedId)return;
      busy=true;saveButton.disabled=true;target.disabled=true;editor.inert=true;presetSelect.disabled=true;presetName.disabled=true;presetButtons.forEach(b=>b.disabled=true);
      try{await action();}catch(error){setStatus(error.message,true);}finally{busy=false;saveButton.disabled=false;target.disabled=false;editor.inert=false;presetSelect.disabled=false;presetName.disabled=false;drawPresets();}
    }
    if(bridge.presets){
      presetsBox.append(el('summary','造型预设'),currentPresetInfo,el('label','已保存的预设',{class:'rr-field',for:'rr-preset'}),presetSelect,presetInfo,el('label','预设名称',{class:'rr-field',for:'rr-preset-name'}),presetName);
      presetSelect.addEventListener('change',()=>{selectedPresetId=presetSelect.value;presetName.value=bridge.presets.list(selectedId).find(p=>p.id===selectedPresetId)?.name||'';drawPresets();});
      const actions=el('div',null,{class:'rr-actions'});
      const add=button('保存为新预设',()=>presetTask(async()=>{const item=await bridge.presets.put(selectedId,{name:presetName.value,profile:draft});selectedPresetId=item.id;presetName.value=item.name;setStatus('预设已保存。要用于后续生图，点击「套用并保存」。');}),{id:'rr-preset-add'});
      const update=button('更新所选预设',()=>presetTask(async()=>{const item=await bridge.presets.put(selectedId,{id:selectedPresetId,name:presetName.value,profile:draft});presetName.value=item.name;setStatus('所选预设已更新。当前生图设置仍以最近一次「保存参考设置」或「套用并保存」为准。');}),{id:'rr-preset-update','data-needs-preset':'true'});
      const apply=button('套用并保存',()=>{
        if(busy||uploading)return;const item=bridge.presets.list(selectedId).find(p=>p.id===selectedPresetId);if(!item)return;
        if(dirty&&!confirm('当前有未保存的参考修改，套用预设会替换这些修改。继续？'))return;
        presetTask(async()=>{const saved=await engine.save(selectedId,item.profile);draft=saved;dirty=false;footerNote.textContent='已保存';drawEditor();setStatus(`已套用「${item.name}」。后续生图使用这套参考。请确认 Roche 原来的绘图预设也对应当前造型。`);});
      },{id:'rr-preset-apply',class:'rr-primary','data-needs-preset':'true'});
      const remove=button('删除预设',()=>{
        if(busy||uploading)return;const item=bridge.presets.list(selectedId).find(p=>p.id===selectedPresetId);if(!item||!confirm(`删除预设「${item.name}」？当前已保存的生图参考设置会保留。`))return;
        presetTask(async()=>{await bridge.presets.remove(selectedId,item.id);selectedPresetId='';presetName.value='';setStatus('已删除预设。');});
      },{id:'rr-preset-remove','data-needs-preset':'true'});
      presetButtons.push(add,update,apply,remove);actions.append(add,update,apply,remove);presetsBox.append(actions);body.append(presetsBox);
    }
    const editor = el('div', null, { class: 'rr-section' }); body.append(editor);
    body.insertBefore(editor,body.contains(presetsBox)?presetsBox:null);
    let clearSimulation;
    const mark = () => { clearSimulation?.();dirty = true; footerNote.textContent = '有未保存的修改'; drawPresets(); };
    function drawEditor() {
      drawPresets();
      editor.replaceChildren();
      if (!selectedId) { editor.append(el('p', '请先在 Roche 中创建角色或身份，再来添加参考图。', { class: 'rr-help' })); return; }
      const enableLabel = el('label', null, { class: 'rr-check' }), enabled = el('input', null, { type: 'checkbox', id: 'rr-enabled' }); enabled.checked = draft.enabled;
      enabled.addEventListener('change', () => { draft.enabled = enabled.checked; mark(); });
      enableLabel.append(enabled, el('span', '启用这套参考设置')); editor.append(enableLabel);
      editor.append(el('p', bridge.pluginMode ? (engine.find(selectedId)?._rrKind==='persona'?'保存到此人设，线下聊天自动读取；不用在每个角色里重复上传。':'单人最多 4 张。双人逐张提交每人最多 2 张，合成参考板每人最多 4 张。') : '使用此人的参考图生成。', { class: 'rr-help' }));
      if(bridge.pluginMode&&engine.find(selectedId)?._rrKind==='contact'){
        const pair=el('select',null,{id:'rr-paired-persona'});
        pair.append(el('option','跟随当前聊天人设（推荐）',{value:'auto'}),el('option','不使用 user 参考',{value:'off'}));
        const users=engine.entities().filter(e=>e._rrKind==='persona');
        for(const p of users)pair.append(el('option',p.name||p.handle||p.id,{value:p.id}));
        if(draft.pairedPersonaId&&!users.some(p=>String(p.id)===draft.pairedPersonaId))pair.append(el('option','原 user 已不存在，请重新选择',{value:draft.pairedPersonaId}));
        pair.value=draft.userSource==='fixed'?draft.pairedPersonaId:draft.userSource;
        const pairStatus=el('p','',{class:'rr-help',id:'rr-pair-status'});
        const updatePairStatus=()=>{const p=users.find(p=>String(p.id)===pair.value),refs=p&&engine.profile(p.id);pairStatus.textContent=pair.value==='auto'?'只在 user 出镜时使用该聊天人设的参考；线上不追加 user。':pair.value==='off'?'线下只辅助角色，不追加 user。':refs?.enabled&&refs.identityImages.length?`固定使用 ${p.name||p.handle} · ${refs.identityImages.length} 张参考`:'请先为此人设添加、启用并保存参考图。';};
        pair.addEventListener('change',()=>{draft.userSource=['auto','off'].includes(pair.value)?pair.value:'fixed';draft.pairedPersonaId=draft.userSource==='fixed'?pair.value:'';updatePairStatus();mark();});updatePairStatus();
        const pairBox=el('details',null,{class:'rr-slot',id:'rr-user-settings'});pairBox.append(el('summary','线下的我'),el('label','使用哪套人设参考',{class:'rr-field',for:'rr-paired-persona'}),pair,pairStatus);editor.append(pairBox);
        const unnamedSolo=el('select',null,{id:'rr-offline-unnamed-solo'});
        for(const [value,label] of [['auto','自动；未标记的人物场景按本角色辅助'],['character','默认使用本聊天角色的参考'],['user','默认使用绑定 user 的参考']])unnamedSolo.append(el('option',label,{value}));
        unnamedSolo.value=draft.offlineUnnamedSolo;
        unnamedSolo.addEventListener('change',()=>{draft.offlineUnnamedSolo=unnamedSolo.value;mark();});
        pairBox.append(el('label','未标记的单人场景',{class:'rr-field',for:'rr-offline-unnamed-solo'}),unnamedSolo);
      }
      function slot(key, title, hint, images=draft, container=editor) {
        const section = el('div', null, { class: 'rr-slot' });
        section.append(el('h3', title, { class: 'rr-title' }));
        if(hint)section.append(el('p', hint, { class: 'rr-help' }));
        const preview = el('img', null, { class: 'rr-image', alt: title + '预览', loading:'lazy' }); if (images[key]) preview.src = images[key]; preview.hidden = !images[key];
        const file = el('input', null, { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': '上传' + title, id: 'rr-' + key });
        file.addEventListener('change', async () => { const chosen = file.files[0]; if (!chosen||busy) return; const id = selectedId; uploading++; saveButton.disabled = true; target.disabled = true; file.disabled=true;
          try { const data = await readImage(chosen); if (selectedId === id) { images[key] = data; preview.src = data; preview.hidden = false; mark(); setStatus('图片已准备好，请保存。'); } }
          catch (error) { setStatus(error.message, true); } finally { uploading--; saveButton.disabled = busy||uploading>0; target.disabled = busy||uploading>0; file.disabled=false; file.value = ''; }
        });
        const actions = el('div', null, { class: 'rr-actions' }); actions.append(button('移除', () => { if(busy||file.disabled)return; images[key] = ''; preview.removeAttribute('src'); preview.hidden = true; mark(); }));
        if (key === 'identityImage') actions.append(button('使用原锁脸图', () => { const image = bridge.legacyImage(selectedId); if (!image) return setStatus('这个角色还没有可用的原锁脸图。', true); draft[key] = image; preview.src = image; preview.hidden = false; mark(); }));
        section.append(preview, file, actions); container.append(section);
      }
      const identities = el('div', null, { class: 'rr-slot' });
      identities.append(el('h3', `人物参考 · ${draft.identityImages.length} / ${engine.maxIdentityImages}`, { class: 'rr-title' }), el('p', '单人最多提交 4 张人物和部位图，按画面与面具设置选取。主参考可多选，原生锁脸中的一张只是连接入口。', { class: 'rr-help' }));
      const grid=el('div',null,{class:'rr-reference-grid'});identities.append(grid);
      draft.identityImages.forEach((image, index) => {
        const item = el('div', null, { class: 'rr-identity-item' });
        const primary = draft.primaryIndices.includes(index);
        item.append(el('img', null, { class: 'rr-image', alt: `人物参考图 ${index + 1}`, src: image }));
        const actions = el('div', null, { class: 'rr-actions' });
        actions.append(button(primary ? '主参考' : '辅助参考', () => { if (busy || uploading) return; if(primary && draft.primaryIndices.length === 1) return setStatus('至少保留一张主参考，请先将另一张加入主参考。'); draft.primaryIndices = primary ? draft.primaryIndices.filter(i=>i!==index) : [...draft.primaryIndices,index].sort((a,b)=>a-b); mark(); drawEditor(); }, {'data-rr-primary-index':String(index),'aria-pressed':String(primary),'aria-label':primary?'改为辅助参考':'加入主参考'}));
        actions.append(button('移除', () => { if (busy || uploading) return; draft.identityImages.splice(index, 1); draft.primaryIndices=draft.primaryIndices.filter(i=>i!==index).map(i=>i>index?i-1:i); if(draft.identityImages.length&&!draft.primaryIndices.length)draft.primaryIndices=[0]; mark(); drawEditor(); },{'aria-label':`移除第 ${index+1} 张`}));
        item.append(actions); grid.append(item);
      });
      const files = el('input', null, { type: 'file', multiple: '', accept: 'image/png,image/jpeg,image/webp', 'aria-label': '添加人物参考图（可多选）', id: 'rr-identityImages' });
      files.disabled = draft.identityImages.length >= engine.maxIdentityImages;
      files.addEventListener('change', async () => {
        if (busy || uploading) return;
        const selected = [...files.files]; if (!selected.length) return;
        if (selected.length + draft.identityImages.length > engine.maxIdentityImages) { files.value = ''; return setStatus('人物参考图最多 4 张，请减少本次选择或先移除已有图片。', true); }
        uploading++; saveButton.disabled = true; target.disabled = true; files.disabled = true;
        try {
          const prepared = [];
          for (const file of selected) prepared.push(await readImage(file));
          const start=draft.identityImages.length; draft.identityImages.push(...prepared); draft.primaryIndices.push(...prepared.map((_,i)=>start+i)); mark(); drawEditor();
          setStatus(`已添加 ${prepared.length} 张人物图，请保存。`);
        } catch (error) { setStatus(error.message + ' 本次所选图片均未添加。', true); }
        finally { uploading--; saveButton.disabled = busy; target.disabled = busy; files.value = ''; files.disabled = draft.identityImages.length >= engine.maxIdentityImages; }
      });
      identities.append(files, button('添加原锁脸图', () => {
        if (busy || uploading) return;
        if (draft.identityImages.length >= engine.maxIdentityImages) return setStatus('已达 4 张上限，请先移除一张。', true);
        const image = bridge.legacyImage(selectedId);
        if (!engine.validImage(image)) return setStatus('这个角色没有可用的原锁脸图。', true);
        if (draft.identityImages.includes(image)) return setStatus('原锁脸图已经在参考列表中。');
        draft.primaryIndices.push(draft.identityImages.length); draft.identityImages.push(image); mark(); drawEditor();
      }));
      editor.append(identities);
      if(bridge.pluginMode&&typeof createMaskEditor==='function'){
        editor.append(createMaskEditor({draft,el,button,mark,locked:()=>busy||uploading,status:setStatus,
          refresh:()=>{drawEditor();editor.querySelector('#rr-masks').open=true;},
          upload:async(file,done)=>{
            const owner=draft;uploading++;saveButton.disabled=true;target.disabled=true;editor.inert=true;
            try{const image=await readImage(file);if(draft===owner)done(image);}
            catch(error){setStatus(error.message,true);}
            finally{uploading--;saveButton.disabled=target.disabled=editor.inert=busy||uploading>0;}
          }}));
      }
      if(bridge.pluginMode){
        const details=el('details',null,{class:'rr-slot',id:'rr-detail-images'});
        details.append(el('summary','可见部位参考（选填）'),el('p','只需上传想固定的细节，建议裁到对应部位。清楚描述角度或特写时，插件按本轮画面挑选。',{class:'rr-help'}));
        for(const [key,label] of Object.entries(engine.detailSlots))slot(key,label+'参考图','',draft.detailImages,details);
        editor.append(details);
        if(typeof addPortraitControls==='function')
          clearSimulation=addPortraitControls({editor,draft,el,button,slot,mark,engine,bridge,person:engine.find(selectedId),locked:()=>busy||uploading});
      }
      const pairBox=editor.querySelector('#rr-user-settings');if(pairBox)editor.append(pairBox);
      const qualityBox=el('div',null,{class:'rr-slot'}),natural=el('select',null,{id:'rr-natural-mode','aria-label':'人物表现'});
      natural.append(el('option','自然变化',{value:'natural'}),el('option','更贴近参考长相',{value:'faithful'}),el('option','只参考长相',{value:'appearance'}));natural.value=draft.referenceMode;
      natural.addEventListener('change',()=>{draft.referenceMode=natural.value;mark();});
      const height=el('input',null,{type:'number',inputmode:'numeric',min:'80',max:'250',step:'1',id:'rr-height',placeholder:'可选 · cm'});height.value=draft.heightCm||'';
      height.addEventListener('input',()=>{draft.heightCm=height.value?Number(height.value):0;mark();});
      qualityBox.append(el('label','人物表现',{class:'rr-field',for:'rr-natural-mode'}),natural,el('p','「只参考长相」仍会提交人物图，表情、视线和角度优先跟随本轮场景。',{class:'rr-help'}),el('label','身高',{class:'rr-field',for:'rr-height'}),height,el('p','身高仅作构图提示。',{class:'rr-help'}));editor.append(qualityBox);
      const mode = el('select', null, { id: 'rr-mode' }); mode.append(el('option', '自动：场景明确有人物时补图', { value: 'auto' }), el('option', '始终使用人物图（已确认本角色的生成）', { value: 'always' })); mode.value = draft.identityMode;
      mode.addEventListener('change', () => { draft.identityMode = mode.value; mark(); }); editor.append(el('label', '人物图使用方式', { class: 'rr-field', for: 'rr-mode' }), mode);
      const more=el('details',null,{class:'rr-slot',id:'rr-more'});more.append(el('summary','外貌、画风与识别设置'));editor.append(more);more.append(editor.querySelector('label[for="rr-mode"]'),mode);
      function textField(key, title, placeholder) { const input = el('textarea', null, { id: 'rr-' + key, maxlength: '4000', placeholder }); input.value = draft[key]; input.addEventListener('input', () => { draft[key] = input.value; mark(); }); more.append(el('label', title, { class: 'rr-field', for: 'rr-' + key }), input); }
      if(bridge.pluginMode){textField('subjectAliases','图片场景中的其他称呼（可选，旧式描述辅助）','例如：Ghost 或 Z。多个称呼用逗号分开，填写实际昵称，不要填“男人”“女人”等泛称。');editor.querySelector('#rr-subjectAliases').maxLength=500;}
      textField('appearance', '固定外貌', '例如：棕色眼睛、短发、下颌轮廓。这里只写长期不变的特征。');
      slot('styleImage', '画风参考图（可选）', '只参考色调、光线和质感；人物长相仍以人物图为准。站点需要支持多张参考图。');
      more.append(editor.lastElementChild);
      textField('stylePrompt', '固定画风（可选）', '例如：自然摄影、柔和光线、真实皮肤纹理。');
      const guide=el('details',null,{class:'rr-slot'});guide.append(el('summary','怎样选图更自然'),el('p','用同一个人的正面、侧面或 3/4 侧面，加一张半身图。前两张主参考尽量角度不同、清晰且不过度广角；双人图优先取它们。避开四张几乎相同的自拍、夸张大头裁切和混用不同面罩款式。',{class:'rr-help'}),el('p','固定外貌只写肤色、眼睛、脸型、发色、身高、纹身或必要的面罩特征。衣服、动作、神情和灯光交给本轮场景；原绘图前缀里也请移除固定服装和固定表情。参考图不能保证模型每次完全一致。',{class:'rr-help'}));editor.append(guide);
    }
    const adapterBox = el('details', null, { class: 'rr-section' }); adapterBox.append(el('summary', '接口兼容设置'));
    const field = el('select', null, { id: 'rr-field' }); field.append(el('option', 'image — FoxAPI 文档中的写法', { value: 'image' }), el('option', 'image[] — 部分兼容站的多图写法', { value: 'image[]' })); field.value = config.oaiReferenceImageField === 'image[]' ? 'image[]' : 'image';
    field.addEventListener('change', async () => { const old = config.oaiReferenceImageField; try { await bridge.saveField?.(field.value); config.oaiReferenceImageField = field.value; setStatus('接口图片字段已保存。'); } catch (_) { field.value = old || 'image'; setStatus('字段未保存，请重试。', true); } });
    adapterBox.append(el('label', '图片上传字段', { class: 'rr-field', for: 'rr-field' }), field, el('p', '沿用生图配置中的地址、模型和密钥。不会自动探测、试扣费或失败重发。换站后按该站文档选择字段。', { class: 'rr-help' })); if(bridge.saveResultMode){
      const format=el('select',null,{id:'rr-result-mode'});format.append(el('option','沿用接口返回格式',{value:'native'}),el('option','优先返回图片数据',{value:'embedded'}));format.value=bridge.resultMode?.()||'native';
      format.addEventListener('change',async()=>{const old=bridge.resultMode?.()||'native';try{await bridge.saveResultMode(format.value);setStatus('图片保存方式已保存。');}catch{format.value=old;setStatus('保存失败，请重试。',true);}});
      adapterBox.append(el('label','生成图片保存方式',{class:'rr-field',for:'rr-result-mode'}),format,el('p','默认沿用接口返回格式。收到图片链接后仍会尝试下载，交给 Roche 保存。仅在接口支持 response_format 且需要直接返回图片数据时选择第二项。失败后不会自动重发生图请求。',{class:'rr-help'}));
    }body.append(adapterBox);
    const testBox = el('details', null, { class: 'rr-section' }), testPrompt = el('textarea', null, { 'aria-label': '测试场景', placeholder: '例如：这个人在窗边喝咖啡，半身自然光照片。', id: 'rr-test-prompt' });
    const result = el('img', null, { class: 'rr-image', alt: '本次测试生成结果' }); result.hidden = true;
    const testButton = button('测试生成 1 张（会扣费）', async () => {
      if (busy || uploading) return;
      if (!selectedId || !testPrompt.value.trim()) return setStatus('请先选择角色并填写测试场景。', true);
      if (!config.enabled || config.imageProvider !== 'openai') return setStatus('请先在生图配置中启用 OAI Format。', true);
      if (!confirm('将使用当前生图接口生成 1 张图片，会按站点规则扣费。确认开始？')) return;
      busy = true; testButton.disabled = true; saveButton.disabled = true; target.disabled = true; setStatus('正在生成，请勿重复提交……');
      try { const entity = engine.find(selectedId); const image = await engine.generate(testPrompt.value.trim(), config, '', { rocheReferenceProfile: engine.cleanProfile(draft), faceLockEntityId: selectedId, faceLockTargetName: entity?.handle || entity?.name || '' }); if (!image) throw new Error('未返回图片。'); result.src = image; result.hidden = false; setStatus('测试完成。确认满意后，保存角色参考设置。'); }
      catch (error) { setStatus(error.message, true); } finally { busy = false; testButton.disabled = false; saveButton.disabled = false; target.disabled = false; }
    });
    testBox.append(el('summary', '测试效果'), el('p', '仅点击并确认后才会请求生图。测试使用当前未保存的编辑内容，不写入聊天记录。', { class: 'rr-help' }), testPrompt, testButton, result); if (!bridge.pluginMode) body.append(testBox);
    const logsBox = el('details', null, { class: 'rr-section',id:'rr-generation-checks' }), logs = el('div'); logsBox.open=engine.history.some(row=>row.kind==='offline-check');
    const copyHint=el('p','',{class:'rr-help',role:'status','aria-live':'polite',id:'rr-copy-status'});
    const copyText=el('textarea',null,{readonly:'',rows:'7','aria-label':'可手动复制的检查结果',id:'rr-copy-text',style:'user-select:text;-webkit-user-select:text;touch-action:auto'});copyText.hidden=true;
    function selectCheckText(){copyText.focus();copyText.select();copyText.setSelectionRange(0,copyText.value.length);}
    const selectCopy=button('全选检查文字',selectCheckText,{id:'rr-select-check-text'});selectCopy.hidden=true;
    function requestSummary(row){
      return [Number.isInteger(row.sentCount)?'请求图片 '+row.sentCount+' 张':'',row.referenceCount?'参考板含 '+row.referenceCount+' 张素材':'',row.imageField?'上传字段 '+row.imageField:'',row.httpStatus?'HTTP '+row.httpStatus:''].filter(Boolean).join(' · ');
    }
    logsBox.append(el('summary', '生成记录'),el('p','查看线上聊天、相册、线下生图和线下触发检查。本机保留最近 12 条摘要，最长 7 天。',{class:'rr-help'}),button('复制生成与检查记录',async()=>{
      const rows=engine.history;
      if(!rows.length){copyText.hidden=true;selectCopy.hidden=true;copyText.value='';copyHint.textContent='暂时没有生成或检查记录，暂无内容可复制。';return;}
      const text=rows.map(row=>[new Date(row.time).toLocaleString()+' · '+(row.entity||'')+' · '+(row.mode||'生成记录'),row.state==='blocked'?'已暂停，未提交':row.state==='running'?'进行中':row.state==='done'?'完成':'失败或未完成',row.presetLabel?'本次配置：'+row.presetLabel:'',requestSummary(row),row.source?'角色确认依据：'+row.source:'',row.message].filter(Boolean).join('\n')).join('\n\n');
      copyText.value=text;copyText.hidden=false;selectCopy.hidden=false;
      copyHint.textContent='检查文字已显示在下方，可长按文字选择并复制。';
      // Call during the click gesture; the visible readonly field also works without clipboard permission.
      try{await navigator.clipboard.writeText(text);copyHint.textContent='已复制，可发回本聊天；下方也可手动选择复制。';}catch{copyHint.textContent='自动复制不可用：点「全选检查文字」，再长按选中文字，选择「复制」。';}
    },{id:'rr-copy-offline-check'}),copyHint,copyText,selectCopy,logs); body.append(logsBox);
    function renderLogs() {
      logs.replaceChildren();
      if (!engine.history.length) logs.append(el('p', '尚未记录到请求。没有记录不能证明使用了哪套图。', { class: 'rr-help' }));
      for(const row of engine.history){
        const item=el('div',null,{class:'rr-log'});
        const stages={preparing:'准备请求',requesting:'请求中',validation:'本机拦截 · 未发送',network:'连接中断 · 接口结果未知',interface:'接口错误',format:'响应格式待确认',returned:'接口已返回 · 等待 Roche 接收',received:'Roche 已接收',display:'Roche 读取或显示失败','display-unconfirmed':'接口已返回 · 显示未确认',interrupted:'页面中断 · 结果未确认'};
        const status=row.kind==='offline-check'?(row.state==='running'?'检查中':row.state==='done'?'检查完成':'检查未完成'):
          stages[row.stage]||(row.state==='blocked'?'已暂停，未提交':row.state==='running'?'生成中':row.state==='done'?'完成':'失败或未完成');
        item.append(el('p',new Date(row.time).toLocaleString()+' · '+row.entity+' · '+row.mode+' · '+status));
        const requestInfo=requestSummary(row);
        if(requestInfo)item.append(el('p',requestInfo));
        if(row.presetLabel)item.append(el('p','本次配置：'+row.presetLabel));
        if(row.photoStyle)item.append(el('p','拍法：'+row.photoStyle+(row.composition?' · '+row.composition:'')));
        if(row.source)item.append(el('p','角色确认依据：'+row.source));
        item.append(el('p',row.message+(row.skipped?' 本场景跳过了人物参考。':''),{style:'white-space:pre-wrap'}));
        if(row.references||row.prompt){
          const details=el('details',null,{'data-rr-request-details':'true'});details.append(el('summary','查看本次参考图和提示词'));
          details.append(el('p','可以核对入选人物、部位和发图提示词。图片和完整提示词仅留在本页内存。',{class:'rr-help'}));
          (row.references||[]).forEach((ref,index)=>{
            const label=typeof referenceTileLabel==='function'?referenceTileLabel(ref,engine):ref.role==='board'?'双人参考板':ref.role==='detail'?engine.detailSlots[ref.part]+'参考':ref.role==='style'?'画风图':ref.role==='appearance'?'外貌参考':ref.primary?'主参考':'辅助参考';
            details.append(el('p','第 '+(index+1)+' 张 · '+(ref.subjectName?ref.subjectName+' · ':'')+label),el('img',null,{class:'rr-image',src:ref.image,alt:'本次提交的参考图 '+(index+1)}));
          });
          details.append(el('p','图片提示词',{class:'rr-field'}));const text=el('textarea',null,{readonly:'',rows:'6','aria-label':'实际提交的提示词'});text.value=row.prompt||'';details.append(text);item.append(details);
        }
        logs.append(item);
      }
    }
    const unsubscribe = engine.subscribe(renderLogs); renderLogs();
    const backups = el('details', null, { class: 'rr-section' }), importFile = el('input', null, { type: 'file', accept: '.json,application/json', class: 'rr-hidden' });
    backups.append(el('summary','参考设置备份'),el('p','参考图保存在当前浏览器，普通 Roche 备份不包含此插件的图片。换设备前请单独导出。导入按档案 ID 匹配，覆盖对应参考和预设。',{class:'rr-help'}));
    const backupActions = el('div', null, { class: 'rr-actions' });
    backupActions.append(button('导出参考设置', () => { if(busy||uploading)return setStatus('请等待当前操作完成后再导出。'); const url = URL.createObjectURL(new Blob([JSON.stringify(engine.exportProfiles())], { type: 'application/json' })); const a = el('a', '', { href: url, download: 'Roche_人物画风参考.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }), button('导入参考设置', () => { if(busy||uploading)return; if (dirty) return setStatus('请先保存当前修改，再导入备份。', true); importFile.click(); }));
    importFile.addEventListener('change', async () => { if(busy||uploading)return; const file = importFile.files[0]; if (!file) return; if (file.size > 150 * 1024 * 1024) return setStatus('备份文件过大。', true); try { const data = JSON.parse(await file.text()); if (data.format !== 'roche-native-image-references') throw new Error('请选择本功能导出的参考设置文件。'); if (!confirm('导入会覆盖 ID 匹配角色的参考设置，以及备份中包含的对应角色预设库，不修改聊天记录。继续？')) return; await presetTask(async()=>{const result = await engine.importProfiles(data); draft = engine.profile(selectedId);restorePresetSelection();drawEditor(); setStatus(`已恢复 ${result.saved} 个角色、${result.presetsSaved||0} 个预设，跳过 ${result.skipped} 个未匹配角色。`);}); } catch (error) { setStatus(error.message, true); } finally { importFile.value = ''; } });
    backups.append(backupActions, importFile); body.append(backups, status);
    const protectionSection=body.querySelector('details:has(#rr-protection)');if(protectionSection)body.insertBefore(protectionSection,adapterBox);
    const footerNote = el('small', '未修改'), saveButton = button('保存参考设置', async () => { if (busy || uploading || !selectedId) return; busy = true; saveButton.disabled = true; target.disabled = true; editor.inert=true;presetSelect.disabled=true;presetName.disabled=true;try { await engine.save(selectedId, draft); dirty = false; footerNote.textContent = '已保存'; restorePresetSelection();drawPresets(); setStatus(bridge.pluginMode ? '已保存。可回到原聊天或相册生成，之后在本面板查看提交张数。' : '已保存。该角色下一次原生生图会使用这套设置。'); } catch (error) { setStatus('保存失败：' + error.message, true); } finally { busy = false; saveButton.disabled = false; target.disabled = false;editor.inert=false;presetSelect.disabled=false;presetName.disabled=false;drawPresets(); } }, { class: 'rr-primary', id: 'rr-save' });
    footer.append(footerNote, saveButton);
    target.addEventListener('change', () => { if (dirty && !confirm('当前角色的修改还未保存，放弃修改并切换？')) { target.value = selectedId; return; } selectedId = target.value;draft = engine.profile(selectedId);restorePresetSelection(); dirty = false; footerNote.textContent = '未修改'; drawEditor(); setStatus(''); });
    selectedId = target.value; draft = selectedId ? engine.profile(selectedId) : engine.blank(); restorePresetSelection();drawEditor();
    panel.append(head, body, footer); overlay.append(panel); document.body.append(overlay); document.body.style.overflow = 'hidden'; active = panel; panel.focus();
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } if (event.key === 'Tab') { const nodes = [...panel.querySelectorAll('button,input,select,textarea,a[href]')].filter(n => !n.disabled && n.getClientRects().length); const first = nodes[0], last = nodes[nodes.length - 1]; if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } } });
  }
  return { open,dispose(){closeActive?.();} };
}

// Cast information travels with the native image directive. No extra model call.
const referenceCastInstruction = `[ROCHE_REFERENCE_CAST_V1]
仅补充原生 [图片] 描述的元信息，不改变剧情、角色设定、回复格式或图片触发频率。
线下照片保留指定的视角、表情和光线。未指定时抓住本轮有变化的一瞬，写具体的动作、重心或反应。同一地点连续拍摄时，让新动作决定镜头远近，别反复写成低头侧脸、托下巴或两人同时望向同处。只有剧情中实际存在的灯光才写入画面，避免给每张照片套上金色柔光、电影调色和人像虚化。
每条 [图片] 描述末尾自动加一个 [[RR:...]]，表示这张画面中实际可见的人物：char=本线下对话【参与角色列表】中的主角色；user=上文 User 本人；other=任何其他人物（同事、朋友、路人等）。不是整段剧情提到的人，拍摄者、回忆和画外人物不算出镜。
只允许这些写法：[[RR:char]]、[[RR:user]]、[[RR:char,user]]、[[RR:char,other]]、[[RR:user,other]]、[[RR:char,user,other]]、[[RR:other]]、[[RR:none]]。无人风景/物品用 none。多人不等于 user 在场，不能凭 1boy/1girl 或两个人就添加 user。
图片描述仍按原生要求用英文。自动在对应人物描写前用 main character 或 user 指明谁是谁；其他人物用自己的名字/特征。保留原生 [图片] 标签，元信息与描述放同一行，普通剧情正文不显示元信息。不要让用户手填这些内容。`;

const referenceShotInstruction = '保留剧情要求的镜头。分别写清每位出镜者的动作、头朝哪、看着什么和当时的表情，跟随剧情。脸部或眉眼可见时才描述其神情。双眼自然聚焦在当下的目标，允许闭眼、眯眼和细微眉眼变化。分别写明佩戴者和可见细节，长袖遮住手臂时省略纹身，卷袖时标明露出的部位。可在图片指令同一行现有出镜标记后附 [[RR-SHOT:{"view":"external","people":[{"name":"实际姓名或线下 char/user","head":"turns toward the window","gaze":"looks at the cup","expression":"small amused smile","parts":["scene","mask"]}]}]]。视角可用 external、pov、selfie、mirror。普通人物画面保留 scene，戴面罩或在镜中自拍也照此填写。眼睛、面罩、发型、体态、手、纹身或穿着需要参考时，可在 scene 后加 eyes、mask、hair、body、hands、tattoo、clothes。按剧情描写面罩覆盖范围：明确露出发顶时保留 hair 并说明哪部分被面罩遮住，全头覆盖时省略 hair。明确裁切为局部时才单列部位，例如只露手用 hands，面部特写用 face。摄影者未入镜时不列入 people。此标记只写在图片指令。';

const referenceShotParts=['scene','face','eyes','mask','hair','body','hands','tattoo','clothes'];
const referenceShotPattern=/\[\[RR-SHOT:[^\r\n]*?\]\]/gi;

function referenceVisibleHead(scene,view,person,parts,singlePerson){
  const headHidden=/\b(?:no (?:visible )?(?:face|head)|(?:face|head) (?:is )?(?:out of (?:the )?(?:frame|shot)|cropped out|not visible|fully hidden|completely covered)|(?:phone|camera) (?:fully |completely )?(?:covers|hides|obscures) (?:his |her |their |the )?(?:whole |entire )?face|(?:neck|shoulders) down|(?:shot|seen|viewed|photographed) from behind|back (?:of (?:his |her |their |the )?head|to (?:the )?camera)|facing away from (?:the )?camera)\b|不露脸|脸在画外|背对镜头|脸部?被(?:手机|相机)挡住|脖子以下|肩膀以下/i;
  const cues=[person.head,person.gaze,person.expression].filter(cue=>typeof cue==='string');
  if(headHidden.test(scene)||cues.some(cue=>headHidden.test(cue))||referenceExplicitParts(scene).length)return false;

  const faceVisible=/\b(?:face (?:is )?(?:clearly |fully |partly |partially )?(?:visible|in (?:the )?frame)|visible face|unobstructed face|face in profile)\b|露脸|能看见.{0,6}脸|脸部清晰/i;
  const portrait=view==='selfie'||/\b(?:selfie|portrait|head[- ]and[- ]shoulders|waist[- ]up|chest[- ]up)\b|自拍|人像|肖像/i.test(scene);
  if(singlePerson&&faceVisible.test(scene))return true;
  if(singlePerson&&portrait&&(cues.some(cue=>cue.trim())||parts.some(part=>['eyes','mask','hair'].includes(part))))return true;
  // A gaze supplied for the person holding an object does not put a head in a hand detail.
  if(parts.includes('hands')&&parts.every(part=>['hands','tattoo','clothes'].includes(part)))return false;

  // A person's gaze or expression can confirm they are visible in an ordinary scene.
  // A single listed detail continues to describe a crop when the caption is vague.
  return parts.length>1&&[person.gaze,person.expression].some(cue=>typeof cue==='string'&&
    cue.trim()&&!/^(?:none|n\/a|unknown|not visible|obscured|off[- ]camera|hidden)[.!]?$/i.test(cue.trim()));
}

function referenceShot(raw){
  const text=String(raw||'');
  const matches=[...text.matchAll(referenceShotPattern)];
  const scene=text.replace(referenceShotPattern,'').replace(/\[\[RR-SHOT:[^\r\n]*$/gi,'').trim();
  const result={scene,shot:null};
  if(matches.length!==1||matches[0][0].length>2400)return result;
  let data;
  try{data=JSON.parse(matches[0][0].slice(10,-2));}catch{return result;}
  if(!data||!['external','pov','selfie','mirror'].includes(data.view)||!Array.isArray(data.people)||data.people.length>4)return result;
  const people=[];
  for(const person of data.people){
    if(typeof person?.name!=='string'||!person.name.trim()||person.name.length>90)return result;
    const name=person.name.normalize('NFKC').trim();
    if(people.some(p=>p.name.toLowerCase()===name.toLowerCase()))return result;
    if(person.parts!==undefined&&(!Array.isArray(person.parts)||!person.parts.length||person.parts.some(part=>!referenceShotParts.includes(part))))return result;
    const parts=[...new Set(person.parts||['scene'])];
    // Ordinary person shots may list details without explicitly including the whole scene.
    if(!parts.includes('scene')&&!parts.includes('face')&&referenceVisibleHead(scene,data.view,person,parts,data.people.length===1))
      parts.unshift('scene');
    const entry={name,parts};
    if(entry.parts.some(part=>['scene','face','eyes'].includes(part))){
      for(const key of ['head','gaze','expression']){
        if(typeof person[key]==='string'&&person[key].trim())entry[key]=person[key].trim().slice(0,110);
      }
    }
    people.push(entry);
  }
  return {scene,shot:{view:data.view,people}};
}

function referenceShotDirection(shot,names=[]){
  if(!shot)return '';
  const allowed=new Set(names.map(name=>name.normalize('NFKC').toLowerCase()));
  const people=shot.people.filter(person=>allowed.has(person.name.toLowerCase()));
  if(people.length&&people.every(person=>person.parts.includes('hands')&&person.parts.every(part=>['hands','tattoo','clothes'].includes(part))))
    return 'Current shot guidance: '+JSON.stringify({view:shot.view,people})+'\nKeep the close crop on the hands and their gesture. Leave the head outside the frame.';
  return 'Current shot guidance: '+JSON.stringify({view:shot.view,people})+
    '\nFollow the scene for each visible person’s action, gaze, expression and head angle. Use the stated viewpoint where it agrees with the scene. Preserve the requested crop, and keep off-camera people outside the frame.';
}

function referenceExplicitParts(scene){
  const text=String(scene||'');
  if(/\b(?:group|together|two people|both|and the other person)\b|两人|双人|合照/i.test(text))return [];
  const crops={
    hands:/\b(?:hands?[- ]only|only (?:the |his |her |their )?hands? (?:are |is )?(?:visible|in view)|close[-–— ]up of (?:[\w’'-]+['’]s |his |her |their |the |an? )?(?:(?:left|right|large|small|male|female|bare|gloved|tattooed|scarred|calloused|open|clenched) ){0,5}hands?)\b|只(?:拍|露)(?:出)?手|手部特写/i,
    eyes:/\b(?:eyes[- ]only|only (?:his |her |their |the )?eyes (?:are )?(?:visible|in view)|close[- ]up of (?:[\w’']+ )?(?:his |her |their |the )?eyes)\b|只(?:拍|露)(?:出)?眼睛|眼部特写/i,
    tattoo:/\b(?:tattoo[- ]only|close[- ]up of (?:[\w’']+ )?(?:his |her |their |the )?tattoo)\b|只拍(?:左|右)?(?:手腕|前臂|上臂)?纹身|(?:手腕|前臂|上臂)?纹身特写|(?:手腕|前臂|上臂)特写.{0,8}纹身|\bclose[- ]up of (?:[\w’']+ ){0,5}(?:wrist|forearm|upper arm) tattoo/i,
    mask:/\b(?:mask[- ]only|close[- ]up of (?:his |her |their |the |a |an )?(?:mask|balaclava))\b|只拍面罩|面罩特写/i
  };
  const parts=Object.keys(crops).filter(part=>crops[part].test(text));
  if(!parts.length&&referencePartialHand(text))parts.push('hands');
  if(parts.includes('hands')&&!parts.includes('tattoo')&&/\b(?:tattoo(?:s|ed)?|ink lines)\b|纹身/i.test(text)&&
     !/\b(?:no|without|hidden|covered) (?:visible )?tattoos?\b|无纹身|没有纹身/i.test(text))parts.push('tattoo');
  return parts;
}

const referenceFullFrameExclusion=/\bno (?:people|person|humans?) in (?:the )?full[- ]frame\b/gi;
function referencePartialHand(text){
  return text.search(referenceFullFrameExclusion)>=0&&
    /\b(?:hands?|wrist)\b|手部|手腕/i.test(text)&&
    /\b(?:wrist|fingers?|thumb|(?:male|female|his|her|human) hands?|tattoo(?:s|ed)?)\b|手部特写|手腕/i.test(text)&&
    !/\b(?:(?:no|without) (?:visible )?(?:hands?|body parts?)|selfie|portrait|visible face|face (?:is )?(?:clearly )?visible)\b/i.test(text);
}

function referenceSceneCast(raw) {
  const text=String(raw||''),matches=[...text.matchAll(/\[\[RR:([^\]\r\n]*)\]\]/gi)];
  const scene=referenceShot(text.replace(/\[\[RR:[^\]\r\n]*\]\]/gi,'')).scene;
  if(matches.length!==1)return {scene,cast:null};
  const cast=[...new Set(matches[0][1].toLowerCase().split(',').map(s=>s.trim()))];
  if(!cast.length||cast.some(s=>!['char','user','other','none'].includes(s))||cast.includes('none')&&cast.length!==1)return {scene,cast:null};
  return {scene,cast};
}

function referenceOnlineScene(raw) {
  const text=String(raw||'');
  const pattern=/\[\[RR-CAST:\s*([^\]\r\n]*)\]\]/gi;
  const matches=[...text.matchAll(pattern)];
  const labels=matches.length===1?matches[0][1].split('|').map(part=>part.trim()).filter(Boolean):[];
  return {scene:referenceShot(text.replace(pattern,'')).scene,labels:labels.length<=4?labels:[]};
}

function referenceOnlineCastInstruction(names) {
  return [
    '这段只补充原生图片指令的出镜信息。沿用剧情和发图时机，每张图严格使用 [图片] 发图人的真实姓名：英文画面描述。姓名后保留全角冒号，出镜信息写在画面描述的末尾。',
    '如果本轮原本会发图，先根据用户这轮的请求和前文，确认画面里看得见谁。用户说“拍他们”时，承接正在聊的对象。发图者、掌镜人、画外的人和对白提到但看不见的人不算出镜。只有实际自拍或在镜头内，才把发图者列进去。',
    '在英文画面描述里用实际姓名标明每个已知人物的位置或动作，避免只写 two men。已知档案的出镜名单放在同一行末尾，格式 [[RR-CAST:姓名1|姓名2]]，按画面里各人物出现的顺序填写，只抄下列档案名称。其他人物照常描述。无人用 [[RR-CAST:none]]；分不清时省略标记。这个标记只放在图片指令里。',
    referenceShotInstruction,
    '有参考的档案名及称呼：'+names.join('；'),
  ].join('\n');
}

const referenceGroupCastInstruction='[ROCHE_REFERENCE_GROUP_V1] 保留原 [图片] 格式。冒号前仍写实际发图的群成员姓名，冒号后的英文画面提示词请保留每个已知出镜人物的原姓名或昵称，尤其是发图人分享其他角色照片时。摄影者和转发者未入镜时不写入画面。风景或物品照不添加人物。';

async function referenceAnnotateOfflineRequest(input,init,group=false){
  const req=input instanceof Request?input:null;
  if(req&&init?.body===undefined&&!req.headers.get('content-type')?.includes('json'))return null;
  const raw=init?.body===undefined&&req?await req.clone().text():init?.body;
  if(typeof raw!=='string'||raw.length>8*1024*1024)return null;
  if(group&&!raw.includes('NovelAI Instructions'))return null;
  let data;try{data=JSON.parse(raw);}catch{return null;}
  const text=v=>typeof v==='string'?v:Array.isArray(v)?v.filter(p=>p?.type==='text').map(p=>p.text||'').join('\n'):'';
  const append=(v,instruction)=>typeof v==='string'?v+'\n\n'+instruction:[...(Array.isArray(v)?v:[]),{type:'text',text:instruction}];
  function edit(v,depth=0){
    if(!v||typeof v!=='object'||depth>3)return false;
    if(Array.isArray(v.messages)){
      const systems=[text(v.system),...v.messages.filter(m=>m?.role==='system'||m?.role==='developer').map(m=>text(m.content))];
      if(group){
        if(!systems.some(s=>s.includes('格式：[图片] 角色真实姓名：(English Prompt)')&&s.includes('【图片生成/NovelAI Instructions】'))||
          systems.some(s=>s.includes('你正在进行“线下见面模式”')||s.includes('[ROCHE_REFERENCE_GROUP_V1]')))return false;
      }else if(!systems.some(s=>s.includes('你正在进行“线下见面模式”'))||!systems.some(s=>s.includes('【图片生成/NovelAI Instructions】'))||systems.some(s=>s.includes('[ROCHE_REFERENCE_CAST_V1]')))return false;
      const cast=group?referenceGroupCastInstruction:referenceCastInstruction;
      const instruction=systems.some(s=>s.includes('[[RR-SHOT:'))?cast:cast+'\n'+referenceShotInstruction;
      if(v.system!==undefined)v.system=append(v.system,instruction);
      else {const target=v.messages.find(m=>(m?.role==='system'||m?.role==='developer')&&text(m.content).includes('【图片生成/NovelAI Instructions】'));target.content=append(target.content,instruction);}
      return true;
    }
    if(v.payload&&edit(v.payload,depth+1))return true;
    if(v.body){
      if(typeof v.body!=='string')return edit(v.body,depth+1);
      try{
        const decoded=v.bodyEncoding==='base64'?new TextDecoder().decode(Uint8Array.from(atob(v.body),c=>c.charCodeAt(0))):v.body;
        const child=JSON.parse(decoded);if(!edit(child,depth+1))return false;
        const encoded=JSON.stringify(child);
        v.body=v.bodyEncoding==='base64'?btoa(Array.from(new TextEncoder().encode(encoded),b=>String.fromCharCode(b)).join('')):encoded;
        return true;
      }catch{return false;}
    }
    return false;
  }
  if(!edit(data))return null;
  const headers=new Headers(init?.headers||req?.headers);headers.delete('content-length');
  const next={...init,headers,body:JSON.stringify(data)};
  return req?{input:new Request(req,next),init:undefined}:{input,init:next};
}

function createOfflineImageCheck({report,prepareRequest}) {
  let active=true;
  const checks=new Set(),events=[],readers=new Set(),timers=new Set(),backend=new Map();
  const emit=row=>{if(active)report(row);};
  const contentText=value=>typeof value==='string'?value:Array.isArray(value)?value.filter(p=>p?.type==='text'||p?.type==='output_text').map(p=>typeof p.text==='string'?p.text:'').join(''):'';
  function payloadAt(value,depth=0){
    if(!value||typeof value!=='object'||depth>3)return null;
    if(Array.isArray(value.messages))return value;
    if(value.payload)return payloadAt(value.payload,depth+1);
    if(value.body){
      try{return payloadAt(typeof value.body==='string'?JSON.parse(value.bodyEncoding==='base64'?new TextDecoder().decode(Uint8Array.from(atob(value.body),c=>c.charCodeAt(0))):value.body):value.body,depth+1);}catch{}
    }
    return null;
  }
  function summary(row){
    const check=row.offlineCheck;
    const lines=['本轮请求：'+(check.requirement?'包含 Roche 原生「每轮生图」要求。':'未找到 Roche 原生「每轮生图」要求。')];
    if(!check.replyChecked)lines.push(check.responseNote||'正在检查模型返回内容……');
    else if(check.validDirectives)lines.push('模型回复：检测到 '+check.validDirectives+' 条有内容的原生 [图片] 指令。');
    else{
      lines.push('模型回复：没有检测到有内容的原生 [图片] 指令。');
      if(check.emptyDirectives)lines.push('发现空的 [图片] 标签。');
      if(check.alternativeFormat)lines.push('发现其他图片标签写法，Roche 可能无法按原生格式识别。');
    }
    if(check.finishReason==='length'||check.finishReason==='max_tokens')lines.push('接口表示回复达到长度上限，末尾图片指令可能尚未输出。');
    if(check.imageRequest)lines.push('后续请求：已观察到与该图片描述匹配的'+check.imageRequest+'。具体成功或失败请看对应生图记录。');
    else if(check.replyChecked&&check.validDirectives)lines.push('后续请求：尚未观察到匹配的生图请求。这项检查不会代替 Roche 发起生成。');
    row.message=lines.join('\n');emit(row);
  }
  function associate(row){
    if(!row.scenes?.length)return;
    const match=events.find(e=>e.time>=row.time&&e.time-row.time<180000&&row.scenes.some(scene=>e.prompt.includes(scene)));
    if(match)row.offlineCheck.imageRequest=match.kind;
  }
  function noteImage(prompt,kind){
    if(!active||typeof prompt!=='string')return;
    events.unshift({time:Date.now(),prompt,kind});events.splice(24);
    for(const row of checks){associate(row);summary(row);}
  }
  async function inspect(input,init){
    if(!active)return null;
    const req=input instanceof Request?input:null,url=typeof input==='string'?input:input instanceof URL?input.href:req?.url;
    if(!url)return null;
    const method=String(init?.method||req?.method||'GET').toUpperCase();
    if(method==='GET')return backend.get(new URL(url,location.href).href)||null;
    if(method!=='POST')return null;
    let body=init?.body;
    if(body===undefined&&req&&req.headers.get('content-type')?.includes('application/json'))body=await req.clone().text();
    if(typeof body!=='string'||body.length>8*1024*1024)return null;
    let envelope;try{envelope=JSON.parse(body);}catch{return null;}
    const payload=payloadAt(envelope);if(!payload)return null;
    const systems=[contentText(payload.system),...payload.messages.filter(m=>m?.role==='system'||m?.role==='developer').map(m=>contentText(m.content))];
    if(!systems.some(s=>s.includes('你正在进行“线下见面模式”')))return null;
    const row={kind:'offline-check',time:Date.now(),entity:'线下自动生图',mode:'线下触发检查',state:'running',offlineCheck:{requirement:systems.some(s=>s.includes('【图片生成/NovelAI Instructions】')),replyChecked:false},message:''};
    checks.add(row);while(checks.size>12)checks.delete(checks.values().next().value);
    summary(row);
    return {row,url:new URL(url,location.href).href};
  }
  function analyse(ctx,raw){
    const row=ctx.row;let text='',found=false,finishReason='',streamed='',snapshot='',parsedAny=false,pendingId='';
    function packet(data){
      if(!data||typeof data!=='object')return;
      if(typeof data.requestId==='string'&&!data.content)pendingId=data.requestId;
      const first=data.choices?.[0];
      if(first){parsedAny=true;const delta=contentText(first.delta?.content);streamed+=delta;if(first.message?.content!==undefined){snapshot=contentText(first.message.content);found=true;}if(delta)found=true;finishReason=first.finish_reason||finishReason;}
      if(data.type==='content_block_delta'&&data.delta?.type==='text_delta'){streamed+=String(data.delta.text||'');found=true;parsedAny=true;}
      if(data.type==='content_block_start'&&data.content_block?.type==='text'){streamed+=String(data.content_block.text||'');found=true;parsedAny=true;}
      if(data.type==='message_delta')finishReason=data.delta?.stop_reason||finishReason;
      if(data.type==='message'&&Array.isArray(data.content)){snapshot=contentText(data.content);found=true;parsedAny=true;finishReason=data.stop_reason||finishReason;}
      if(typeof data.content==='string'){snapshot=data.content;found=true;parsedAny=true;}
    }
    if(/^\s*\{/.test(raw)){try{packet(JSON.parse(raw));}catch{}}
    else for(const line of raw.split(/\r?\n/)){const m=line.match(/^data:\s*(.*)$/);if(!m||m[1]==='[DONE]')continue;try{packet(JSON.parse(m[1]));}catch{}}
    text=snapshot||streamed;
    if(pendingId&&!found){
      const resultUrl=new URL(ctx.url);resultUrl.pathname=resultUrl.pathname.replace(/\/api\/chat\/?$/,'/api/result/'+encodeURIComponent(pendingId));
      if(resultUrl.href!==ctx.url)backend.set(resultUrl.href,ctx);
      row.state='running';row.offlineCheck.responseNote='后台已接受聊天任务，当前响应未包含最终回复；等待同一页面读取结果。';summary(row);return;
    }
    if(!found&&!parsedAny){row.state='failed';row.offlineCheck.responseNote='当前回复结构暂无法检查；不能据此认定模型没有输出图片指令。';summary(row);return;}
    const tags=text.match(/\[图片\]\s*.*?(?=\n|$)/g)||[],scenes=tags.map(tag=>tag.slice(4).trim()).filter(Boolean);
    row.scenes=scenes.flatMap(scene=>{const out=[scene];const named=scene.match(/^[^:：\n]{1,80}[:：]\s*([\s\S]+)$/);if(named)out.push(named[1].trim());return out;}).filter(s=>s.length>=8);
    Object.assign(row.offlineCheck,{replyChecked:true,validDirectives:scenes.length,emptyDirectives:tags.length-scenes.length,alternativeFormat:/【图片】|\[(?:image|Image|IMAGE)\]|<image>|\[图片[：:]/.test(text),finishReason});
    row.state='done';associate(row);summary(row);
    for(const [url,value]of backend)if(value===ctx)backend.delete(url);
  }
  async function consume(ctx,response){
    let reader,timer;
    try{
      if(!response.ok){ctx.row.state='failed';ctx.row.offlineCheck.responseNote='聊天接口返回 HTTP '+response.status+'，尚未完成图片指令检查。';summary(ctx.row);return;}
      reader=response.clone().body?.getReader();if(!reader)throw Error('no-body');readers.add(reader);
      const decoded=new TextDecoder();let raw='',bytes=0;
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),180000);timers.add(timer);});
      for(;;){const {done,value}=await Promise.race([reader.read(),timeout]);if(done)break;bytes+=value.byteLength;if(bytes>4*1024*1024)throw Error('limit');raw+=decoded.decode(value,{stream:true});if(!active)throw Error('disposed');}
      raw+=decoded.decode();if(active)analyse(ctx,raw);
    }catch(error){
      if(active){ctx.row.state='failed';ctx.row.offlineCheck.responseNote=error.message==='limit'?'回复较长，检查已停止；不能据此判断图片指令是否缺失。':'本次回复未能完整检查；不能据此判断图片指令是否缺失。';summary(ctx.row);}
    }finally{if(timer){clearTimeout(timer);timers.delete(timer);}if(reader){readers.delete(reader);reader.cancel().catch(()=>{});}}
  }
  async function forward(ctx,input,init,fetchBase){
    try{let prepared;try{prepared=await prepareRequest?.(input,init);}catch{}const response=await fetchBase(prepared?.input||input,prepared?prepared.init:init);consume(ctx,response).catch(()=>{});return response;}
    catch(error){ctx.row.state='failed';ctx.row.offlineCheck.responseNote='聊天连接未完成，尚未检查到最终图片指令。';summary(ctx.row);throw error;}
  }
  return {inspect,forward,noteImage,dispose(){active=false;for(const timer of timers)clearTimeout(timer);timers.clear();for(const reader of readers)reader.cancel().catch(()=>{});readers.clear();checks.clear();backend.clear();events.length=0;}};
}

// Return embedded pixels to Roche so its existing local save / ImgBB path applies.
// No generation retries and no new image hosting service.
function createReferenceResultTransport({fetchBase,mode=()=> 'native',notify=()=>{}}){
  const encode=buffer=>{const a=new Uint8Array(buffer);let s='';for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s);};
  const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)));
  const imageRoute=url=>{try{return /\/images\/(edits|generations)\/?$/.test(new URL(url,location.href).pathname);}catch{return false;}};
  async function prepare(input,init){
    const req=input instanceof Request?input:null;
    if(String(init?.method||req?.method||'GET').toUpperCase()!=='POST')return null;
    const url=req?.url||String(input),headers=new Headers(init?.headers||req?.headers);
    let body=init?.body,envelope=null,target=url;
    if(body===undefined&&req){const copy=req.clone();body=headers.get('content-type')?.includes('multipart/form-data')?await copy.formData():await copy.text();}
    if(typeof body==='string'){try{body=JSON.parse(body);}catch{return null;}}
    if(!imageRoute(target)){
      if(!body||typeof body.url!=='string'||!imageRoute(body.url))return null;
      envelope=body;target=body.url;
      if(body.bodyEncoding==='base64'){
        const bytes=Uint8Array.from(atob(body.body),c=>c.charCodeAt(0));
        body=new Headers(envelope.headers).get('content-type')?.includes('multipart/form-data')?await new Response(bytes,{headers:envelope.headers}).formData():JSON.parse(decode(envelope.body));
      }else body=typeof body.body==='string'?JSON.parse(body.body):body.body;
    }
    const model=String(body instanceof FormData?body.get('model'):body?.model||'');
    // Official GPT Image returns base64 natively and rejects response_format.
    const official=new URL(target,location.href).hostname==='api.openai.com';
    const hasFormat=body instanceof FormData?body.has('response_format'):Object.hasOwn(body,'response_format');
    const change=!hasFormat&&mode()==='embedded'&&/^(gpt-image|dall-e)(?:[- .]|$)/i.test(model)&&(!official||/^dall-e/i.test(model));
    if(!change)return {input,init,url,headers,envelope};
    if(body instanceof FormData){const copy=new FormData();for(const [k,v] of body)copy.append(k,v);body=copy;body.set('response_format','b64_json');}
    else body={...body,response_format:'b64_json'};
    const packedBody=body instanceof FormData?body:JSON.stringify(body);let outgoing=packedBody;
    if(envelope){
      outgoing=await packReferenceImageProxy(envelope,packedBody);
    }else{headers.delete('content-length');headers.delete('content-type');if(!(body instanceof FormData))headers.set('content-type','application/json');}
    return {input:req?new Request(req,{...init,body:outgoing,headers}):input,init:req?undefined:{...init,body:outgoing,headers},url,headers,envelope};
  }
  function candidates(data,depth=0){
    if(!data||depth>6)return [];
    if(typeof data==='string')return /^https?:\/\//i.test(data)||/^data:image\//i.test(data)?[data]:[];
    if(Array.isArray(data))return data.flatMap(x=>candidates(x,depth+1));
    if(typeof data!=='object')return [];
    for(const k of ['b64_json','b64','base64','image_base64'])if(typeof data[k]==='string'&&data[k])return [data[k].startsWith('data:')?data[k]:'data:image/png;base64,'+data[k]];
    const nested=['data','images','output','result','results','candidates','content','parts'].flatMap(k=>candidates(data[k],depth+1));
    if(nested.length)return nested;
    for(const k of ['url','image_url','imageUrl','output_url','image'])if(data[k]){const found=candidates(data[k],depth+1);if(found.length)return found;}
    return [];
  }
  async function download(url,ctx,signal){
    const destination=new URL(url);if(!/^https?:$/.test(destination.protocol)||destination.username||destination.password)throw Error('invalid-image-url');
    const controller=new AbortController(),abort=()=>controller.abort();
    if(signal?.aborted)throw Error('aborted');signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,20000);
    try{
      let response;
      // Reuse only the proxy already configured for this request.
      if(ctx.envelope){
        const headers=new Headers(ctx.headers);headers.delete('content-length');headers.set('content-type','application/json');
        response=await fetchBase(ctx.url,{method:'POST',headers,signal:controller.signal,body:JSON.stringify({url,method:'GET',headers:{Accept:'image/*'}})});
      }else response=await fetchBase(url,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response.ok||response.headers.get('x-ai-proxy-error')==='true')throw Error('download-failed');
      if(Number(response.headers.get('content-length'))>25*1024*1024)throw Error('image-too-large');
      const reader=response.body.getReader();let size=0;const parts=[];
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>25*1024*1024){await reader.cancel();throw Error('image-too-large');}parts.push(value);}
      const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
      const ascii=(a,b)=>String.fromCharCode(...bytes.subarray(a,b));
      const mime=bytes[0]===137&&ascii(1,4)==='PNG'?'image/png':bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP'?'image/webp':/^GIF8[79]a$/.test(ascii(0,6))?'image/gif':null;
      if(!mime)throw Error('not-image');
      return 'data:'+mime+';base64,'+encode(bytes);
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  return async function(input,init){
    let ctx;try{ctx=await prepare(input,init);}catch{}if(!ctx)return fetchBase(input,init);
    const response=await fetchBase(ctx.input,ctx.init);
    if(!response.ok||response.headers.get('x-ai-proxy-error')==='true')return response;
    try{
      const data=await response.clone().json(),items=candidates(data);if(!items.length)return response;
      const values=[];let remote=false;
      for(const item of items){
        if(item.startsWith('data:image/'))values.push(item);
        else try{values.push(await download(item,ctx,init?.signal||(input instanceof Request?input.signal:undefined)));}catch{remote=true;values.push(item);}
      }
      const headers=new Headers(response.headers);for(const key of ['content-length','content-encoding','etag'])headers.delete(key);
      headers.set('content-type','application/json');headers.set('x-roche-image-storage',remote?'remote':'embedded');
      if(remote)notify('接口只返回外部链接，图片未能下载保存；请及时保存原图。未重新生图。可在接口兼容设置选择「优先返回图片数据」。');
      return new Response(JSON.stringify({...data,data:values.map(x=>x.startsWith('data:')?{b64_json:x}:{url:x})}),{status:response.status,statusText:response.statusText,headers});
    }catch{return response;}
  };
}

const REFERENCE_PHOTO_STYLES = Object.freeze({
  original: {
    label: '原样',
    hint: '沿用这次场景和现有画风设置。',
  },
  snapshot: {
    label: '手机随手拍',
    emptyPrompt: 'Handheld phone snapshot, available light, informal framing and natural colour.',
    hint: '正在做事的一瞬间，日常光线和随手取景。',
    prompt: 'An everyday handheld phone photo, caught during one action already implied by the scene. Let the posture, hands and eye line show the action in progress. Use the location’s existing light, an informal off-center frame, normal skin texture and believable foreground depth. Slight motion softness is welcome only where something is actually moving.',
  },
  front: {
    label: '前置近拍',
    emptyPrompt: 'Close phone shot, mild wide-angle perspective and available light.',
    hint: '手持前置镜头，脸和环境有真实的远近差。',
    prompt: 'A close phone front-camera snapshot. Use the nearest plausible viewpoint from the existing cast, with mild wide-angle perspective from arm’s length. Where the scene allows it, crop a little at the edge and leave the secondary subject occupied with their own activity. Keep faces coherent at their different distances. Any person holding the camera is visible only if already part of the depicted scene.',
  },
  flash: {
    label: '暗处闪光',
    emptyPrompt: 'Phone snapshot in low light, subtle flash falloff where consistent with the scene.',
    hint: '环境偏暗，近处照亮，背景自然落暗。',
    prompt: 'An unretouched phone snapshot in available low light. If consistent with the scene’s lighting, a small on-camera flash lights nearby skin and fabric with quick falloff into a dark background. A little highlight clipping or shadow noise is enough. Capture the interrupted moment; avoid a staged studio flash arrangement.',
  },
  bystander: {
    label: '旁人抓拍',
    emptyPrompt: 'Casual off-centre phone photo, existing light and an unobstructed view of the subject.',
    hint: '侧后方视角，允许前景遮挡，人物继续做自己的事。',
    prompt: 'An informal phone photo taken from a bystander’s plausible position. Use a slight side or over-the-shoulder angle if the scene leaves the angle open. A nearby sleeve, chair or table edge may partly enter the frame if already plausible in this setting. Let the subjects stay engaged in their activity with scene-appropriate gaze and expressions.',
  },
});

const offlineReferencePhotography = Object.freeze({
  label: '线下自然抓拍',
  prompt: 'Preserve the stated action, viewpoint, mood and lighting. Where color and light are open, use restrained saturation, realistic skin tones, soft local contrast and gentle highlight roll-off. Keep the shadows shaped by the actual light sources.'
});

function referencePhotoStyle(value) {
  return Object.hasOwn(REFERENCE_PHOTO_STYLES, value) ? value : 'original';
}

function onlineReferencePhotoStyle(context, value) {
  return context?.channel === 'online' && ['聊天待生成图片', '群聊生图'].includes(context.source)
    ? REFERENCE_PHOTO_STYLES[referencePhotoStyle(value)]
    : REFERENCE_PHOTO_STYLES.original;
}

function locationLight(scene){
  // Use scene words, never the reference descriptions or negative prompt.
  if(/(?:单色|黑白|霓虹|高饱和|浓郁色彩|暖色滤镜|胶片调色)|\b(?:monochrome|black and white|neon|highly saturated|vivid colou?rs?|colour graded|color graded)\b/i.test(scene))return '';
  const snow=/积雪|白雪|雪地|雪景|下雪|飘雪|雪山|\bsnow(?:y|fall|ing|flakes?)?\b/i.test(scene);
  const lamp=/灯光|灯串|彩灯|路灯|暖灯|灯笼|烛光|壁炉|暖光|\b(?:lamps?|lanterns?|candles?|candlelight|fireplace|fairy lights|warm light(?:s|ing)?|streetlights?|string lights|christmas lights)\b/i.test(scene);
  const night=/夜晚|夜里|夜景|深夜|暮色|傍晚|极光|\b(?:night|nighttime|dusk|twilight|aurora|northern lights)\b/i.test(scene);
  return [
    snow?'Retain the texture of snow and subtle colour in its shadows. Let it reflect the sky and nearby light.':'',
    lamp?'Keep pools of warmth local to the lights. Let the rest of the frame retain its ambient white balance.':'',
    night?'Keep night shadows dark and readable. Small lights stay small, with a natural drop in brightness.':''
  ].filter(Boolean).join(' ');
}

function unscriptedFraming(job,scene){
  // Stable for retries. No cross-chat state or request identifiers leave this function.
  const variations=[
    'Include a little space around the action so the location remains legible.',
    'Let the main gesture sit just off centre, with its immediate context in view.',
    'Use a comfortable observation distance. Frame the change in movement as it happens.',
    'Choose a vantage point that shows how the action relates to its surroundings.'
  ];
  let n=0;
  for(const char of String(job?.id||scene))n=(n*33+char.codePointAt(0))>>>0;
  return variations[n%variations.length];
}

function referencePhotoStyleForScene(context,value){
  if(context?.channel!=='offline')return onlineReferencePhotoStyle(context,value);
  const scene=String(context.scene||'').replace(/\[\[RR[^\n]*?\]\]/gi,'').split(/\bAvoid\s*:/i)[0];
  const view=context.shot?.view;
  const framing=[
    [/\b(?:close[- ]?up|macro|detail shot|only (?:his|her|the) hands?|tight crop)\b|特写|只拍|局部/i,'局部特写','Keep the tight crop on the stated detail. Do not zoom out to show faces.'],
    [/\b(?:mirror|reflection)\b|对镜|镜中/i,'镜中取景','Keep the camera and reflected gestures consistent with the mirror.'],
    [/\b(?:pov|first.person)\b|第一视角|第一人称/i,'第一视角','Only include what the viewpoint character can actually see from that position.'],
    [/\bselfie\b|自拍/i,'自拍','Use the stated selfie viewpoint and its real arm-length perspective.'],
    [/\b(?:wide (?:shot|angle)|full[- ]body|medium shot|over.the.shoulder|portrait|low angle|high angle|side (?:view|profile)|profile view|eye.level|frontal view|top.down|bird.s.eye|(?:wide|medium|low|high)[- ]angle|full[- ]length|three.quarter view|from behind|from above|waist.up|head.and.shoulders|overhead|long shot)\b|全景|远景|近景|中景|半身|全身|俯拍|仰拍|过肩|侧脸|侧面|背影|背后|平视/i,'指定构图','Respect the requested crop and camera height exactly.'],
    [/\b(?:walk\w*|run(?:s|ning)?|leav\w+|arriv\w+|cross\w*|street|landscape)\b|走进|走过|跑步|街头|风景/i,'环境与动线','Leave room in the direction of movement and show how the action relates to the setting.'],
    [/\b(?:cook\w*|stir\w*|pour\w*|chop\w*|fix\w*|tying|wip\w*|reach\w*|lifting)\b|做饭|切菜|倒水|整理|擦拭|伸手|举铁/i,'动作中景','Frame the existing gesture and its object together, leaving enough context for the motion to read.'],
    [/\b(?:laugh\w*|smil\w*|talk\w*|whisper\w*|hug\w*|embrac\w*|convers\w*|kiss\w*|cuddl\w*|chatting)\b|笑|交谈|说话|低语|拥抱|亲吻|相拥/i,'互动反应','Time the shot to a visible response in the exchange. Keep the gesture and the response distinct.']
  ];
  const chosen=view&&view!=='external'&&!framing[0][0].test(scene)?framing[{mirror:1,pov:2,selfie:3}[view]]:framing.find(([re])=>re.test(scene));
  const [label,hint]=chosen?chosen.slice(1):['场景抓拍',''];
  const partial=context.shot?.people?.some(p=>p.parts?.length&&!p.parts.includes('scene'));
  const open=!partial&&(!chosen||framing.indexOf(chosen)>=5);
  const variation=open?unscriptedFraming(context.job,scene):'';
  const direction=[offlineReferencePhotography.prompt,locationLight(scene),hint,variation].filter(Boolean).join(' ');
  return {...offlineReferencePhotography,composition:label,prompt:direction};
}

function applyReferencePhotoStyle(prompt, style, usesIdentity, emptyScene=false) {
  if (!style?.prompt) return prompt;
  if (emptyScene && style.emptyPrompt) return prompt+'\n\n'+style.emptyPrompt;
  if(style.composition){
    const focus=usesIdentity?' Use the identity photos for stable features only. Leave the reference pose, expression, background and lighting behind.':'';
    return prompt+'\n\nPhotography direction for this new image: '+style.prompt+
      ' Keep the original cast, setting and crop. Only visible details belong in the frame.'+focus;
  }
  const framing = 'Photography direction for this new image: ' + style.prompt +
    ' Use this direction in place of generic centered portrait framing, studio polish or default camera language. Preserve the current scene’s people, action, setting, clothing and any story-specific viewpoint or light. Avoid adding subjects or staging a portrait just to show a face.';
  const identity = usesIdentity
    ? 'Use the identity photos for stable facial features only. Reconstruct the head at the angle, scale and expression required by this shot. The reference crop, gaze, head tilt, clothing and lighting do not carry over. A face partly cropped, turned away or naturally occluded should stay that way when the scene calls for it.'
    : '';
  return [prompt, framing, identity].filter(Boolean).join('\n\n');
}

async function packReferenceImageProxy(envelope,body){
  const entries=Array.isArray(envelope.headers)?envelope.headers:Object.entries(envelope.headers||{});
  const contentTypeKey=entries.find(([name])=>name.toLowerCase()==='content-type')?.[0]||'Content-Type';
  const headers=Object.fromEntries(entries.filter(([name])=>!['content-type','content-length'].includes(name.toLowerCase())));
  // Keep Roche's original proxy header spelling and send JSON as native text.
  if(typeof body==='string'){
    headers[contentTypeKey]='application/json';
    return JSON.stringify({...envelope,headers,body,bodyEncoding:'text'});
  }
  const request=new Request('https://roche.local/form-data',{method:'POST',body});
  headers[contentTypeKey]=request.headers.get('content-type');
  const bytes=new Uint8Array(await request.arrayBuffer());
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  return JSON.stringify({...envelope,headers,body:btoa(binary),bodyEncoding:'base64'});
}

async function referenceImageRequest(input,init){
  const req=input instanceof Request?input:null;
  if(String(init?.method||req?.method||'GET').toUpperCase()!=='POST')return false;
  const matches=url=>{try{return /\/images\/(?:edits|generations)\/?$/.test(new URL(url,location.href).pathname);}catch{return false;}};
  if(matches(req?.url||String(input)))return true;
  let body=init?.body;
  if(body===undefined&&req&&req.headers.get('content-type')?.includes('application/json'))body=await req.clone().text();
  if(typeof body!=='string'||!body.includes('/images/'))return false;
  try{const data=JSON.parse(body);return typeof data?.url==='string'&&matches(data.url);}catch{return false;}
}
function createReferenceNetwork({profiles, native, engine, field, toast, fetchBase, presetLabel,offlineCheck,album,annotateGroup,protect=()=>false,resolveContext,photoStyle,boardMode,makeBoard,observeDelivery}) {
  let active = true;
  const pending = new Map();
  const decode = text => Uint8Array.from(atob(text), c=>c.charCodeAt(0));
  const digest = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('');
  function failure(message) { toast(message); return new Response(JSON.stringify({error:{message:'[多图参考插件] '+message}}), {status:403,headers:{'Content-Type':'application/json','x-roche-reference-error':'true'}}); }
  const protecting=()=>protect()&&Object.values(profiles()).some(p=>p.enabled);
  function blocked(message,prompt=''){
    const text=message+' 本次已在本机暂停，未提交生图接口；请在多图参考中检查对应人物的绑定和本次图片场景。';
    engine.report({time:Date.now(),entity:'参考保护',mode:'提交前检查',count:0,state:'blocked',stage:'validation',prompt:referenceShot(prompt).scene,message:text});
    return failure(text);
  }
  function hasImage(data, depth=0) {
    if (!data || depth>6) return false;
    if (typeof data==='string') return /^https?:\/\//.test(data)||/^data:image\//.test(data)||(data.length>100&&/^[A-Za-z0-9+/=\s_-]+$/.test(data));
    if (Array.isArray(data)) return data.some(x=>hasImage(x,depth+1));
    if (typeof data!=='object') return false;
    return ['b64_json','b64','base64','image_base64','image','url','image_url','imageUrl','output_url','data','images','output','result','results','candidates','content','parts','inlineData','inline_data'].some(k=>hasImage(data[k],depth+1));
  }
  const responseHelp={401:'生图接口认证失败，请检查生图配置的接口地址和 API Key',403:'接口拒绝请求',404:'接口或模型不可用',413:'参考图超过接口大小限制',429:'请求频率或额度受限'};
  // Provider messages may echo credentials, signed URLs, or the entire prompt.
  // Only report known field names and fixed summaries. Leave Roche's response intact.
  async function rejectionDetail(response){
    if(!response.body||Number(response.headers.get('content-length'))>65536)return '';
    let reader;
    try{
      reader=response.clone().body.getReader();
      const decoder=new TextDecoder();
      let text='',bytes=0;
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.length;
        if(bytes>65536)return '';
        text+=decoder.decode(value,{stream:true});
      }
      text+=decoder.decode();
      let data;
      try{data=JSON.parse(text);}catch{if(/^\s*</.test(text))return '';}
      const err=data?.error??(Array.isArray(data?.detail)?data.detail[0]:data);
      const reason=[err?.message,err?.msg,err?.code,err?.type,data?.message,data?.detail,
        typeof err==='string'?err:!data?text:''].filter(x=>typeof x==='string').join(' ').slice(0,4096);
      if(/content_policy|moderation_blocked|safety system|safety violations?|内容审核|安全策略/i.test(reason))return '接口提示内容审核未通过';
      if(/insufficient_quota|insufficient balance|billing_hard_limit|余额不足|额度不足/i.test(reason))return '接口提示额度或余额不足';
      if(/prompt.{0,30}(too long|maximum length|shorter than|at most)|string_too_long|提示词过长/i.test(reason))return '接口提示输入过长，请缩短提示词或把线上拍法设为「原样」';
      const fields=['response_format','output_format','output_compression','input_fidelity','image_size','batch_size','negative_prompt','quality','size','model','prompt','image[]','image','background','moderation','n'];
      const param=String(err?.param??err?.field??err?.loc?.at?.(-1)??data?.param??'').toLowerCase();
      const field=fields.includes(param)?param:reason.toLowerCase().match(/\b(response_format|output_format|output_compression|input_fidelity|image_size|batch_size|negative_prompt|quality|size|model|prompt|image|background|moderation)\b(?:\[\])?/)?.[0];
      if(!field)return '';
      const unsupported=/unsupported|not supported|does not support|unknown parameter|unrecognized|unexpected|不支持|未知参数/i.test(reason);
      const hint=field==='response_format'&&unsupported?'，请在「接口兼容设置」选「沿用接口返回格式」':'';
      return (err?.code==='unsupported_parameter'&&param===field?'接口不支持参数 ':'接口报错涉及 ')+field+hint;
    }catch{return '';}
    finally{reader?.cancel().catch(()=>{});}
  }
  async function responseError(response){
    const code=response.status;
    const proxy=response.headers.get('x-ai-proxy-error')==='true';
    if(code===400||code===422||proxy&&response.ok){
      const detail=await rejectionDetail(response);
      return (proxy?'生图代理 · ':'')+'HTTP '+code+' · '+(detail||'请求被拒，未识别出具体原因');
    }
    return 'HTTP '+code+' · '+(responseHelp[code]||(code>=500?'生图服务出错':'接口返回错误'));
  }
  function forwarded(record,response){
    record.state='done';
    record.stage='returned';
    record.httpStatus=response.status;
    record.message+=response.headers.get('x-roche-image-storage')==='embedded'?' 图片数据已交给 Roche。':
      response.headers.get('x-roche-image-storage')==='remote'?' 接口返回了外部图片，下载未完成。':' 接口已返回图片。';
    if(!observeDelivery?.(record,record.job)){
      record.stage='display-unconfirmed';
      record.message+=' Roche 显示状态尚未确认。';
    }
  }
  async function inspect(input, init) {
    const req = input instanceof Request ? input : null;
    const method=String(init?.method||req?.method||'GET').toUpperCase(); if(method!=='POST')return null;
    const url = typeof input==='string'?input:input instanceof URL?input.href:req?.url;
    if(!url)return null;
    const headers = new Headers(init?.headers||req?.headers);
    let body=init?.body, envelope=null, target=url;
    if(!/\/images\/edits\/?(?:\?|$)/.test(new URL(target,location.href).pathname)) {
      if (typeof body!=='string') { if (!req || !headers.get('content-type')?.includes('application/json')) return null; body=await req.clone().text(); }
      if (!body.includes('images/edits')) return null;
      try{envelope=JSON.parse(body);}catch{return null;}
      if(typeof envelope.url!=='string'||!/\/images\/edits\/?$/.test(new URL(envelope.url,location.href).pathname))return null;
      target=envelope.url;
      if(envelope.bodyEncoding!=='base64'||typeof envelope.body!=='string')return null;
      body=await new Response(decode(envelope.body),{headers:envelope.headers}).formData();
    } else if (!(body instanceof FormData)) {
      const source = req && init?.body===undefined ? req.clone() : new Request(url,{...init,method,headers});
      body=await source.formData();
    }
    if (!(body instanceof FormData)) return null;
    return {body,envelope,url,target,headers,req};
  }
  async function inspectPlain(input,init){
    const req=input instanceof Request?input:null;
    if(String(init?.method||req?.method||'GET').toUpperCase()!=='POST')return null;
    const url=typeof input==='string'?input:input instanceof URL?input.href:req?.url;
    let body=init?.body;
    if(body===undefined&&req)body=await req.clone().text();
    if(typeof body!=='string')return null;
    if(!String(url).includes('/images/generations')&&!body.includes('/images/generations'))return null;
    let data=JSON.parse(body),envelope=null,target=url;
    if(typeof data?.url==='string'){
      envelope=data;target=data.url;
      if(!/\/images\/generations\/?$/.test(new URL(target,location.href).pathname))return null;
      data=typeof data.body==='string'?JSON.parse(data.bodyEncoding==='base64'?new TextDecoder().decode(decode(data.body)):data.body):data.body;
    }
    if(!target||!/\/images\/generations\/?$/.test(new URL(target,location.href).pathname)||typeof data?.prompt!=='string')return null;
    const record={time:Date.now(),entity:'原生生图（未确认角色）',mode:'未使用多图增强',count:0,state:'running',prompt:data.prompt,message:'检测到原生文字生图请求；这次未由插件附加参考图。'};
    return {data,envelope,url,target,headers:new Headers(init?.headers||req?.headers),req,record};
  }
  function preparePlain(info){
    const {data,headers,req}=info;
    let {envelope,url,target}=info;
    const context=resolveContext?.(data.prompt);
    if(context?.blocked||!context?.profile&&!context?.removeTags)return {context,reason:context?.reason,blocked:context?.blocked,sceneOnly:context?.noIdentity};
    // Only known GPT-image routes can be converted from JSON generation to image editing.
    // Do not silently rewrite third-party-specific schemas or existing image inputs.
    const unsupported=reason=>context.nativeLockOff||context.scoped&&context.noIdentity
      ? {context,sceneOnly:true,reason:context.noIdentity?'':reason+'，本次按场景文字生成'}
      : {context,reason,blocked:context.paired||context.scoped};
    if(!/^gpt-image(?:[- .]|$)/i.test(String(data.model||'')))return unsupported('此模型的文字转参考图接口尚未验证');
    if(Object.keys(data).some(k=>!['model','prompt','size','n','quality','background','output_format','output_compression','moderation','user','response_format'].includes(k)))return unsupported('本次接口包含尚未适配的参数，未转换为多图请求');
    const destination=new URL(target,location.href);destination.pathname=destination.pathname.replace(/\/generations\/?$/,'/edits');
    target=destination.href;if(envelope)envelope={...envelope,url:target};else url=target;
    const body=new FormData();for(const [key,value] of Object.entries(data))if(value!=null)body.append(key,String(value));
    return {body,envelope,url,target,headers,req,context};
  }
  const selectedStyle=context=>photoStyle && referencePhotoStyleForScene(context,photoStyle());
  function shotDirection(context,names){
    if(!context?.emptyScene)return referenceShotDirection(context?.shot,names);
    return ({pov:'First-person viewpoint.',mirror:'View reflected in a mirror.'})[context.shot?.view]||'';
  }
  function castPrompt(prompt,context){
    if(context?.nativeLockOff)prompt=referenceSceneCast(prompt).scene;
    if(!context?.scoped||context.channel!=='online')return prompt;
    const scene=referenceOnlineScene(prompt).scene;
    if(!context.visibleNames?.length)return scene;
    const names=context.visibleNames.join(' | ');
    const notes=(context.descriptions||[]).map(person=>person.name+' appearance: '+person.appearance);
    return [scene,'Named people visible in this shot (in scene order): '+names+
      '. Apply each person’s assigned appearance only to visible parts. The sender or photographer stays outside the frame unless the scene places them in it. Keep any other people explicitly shown in the scene distinct.',...notes].join('\n\n');
  }
  async function styleNative(input,init,info,record,style,context){
    const form=info.body instanceof FormData;
    const existing=form?String(info.body.get('prompt')||''):info.data.prompt;
    const cast=[castPrompt(referenceShot(existing).scene,context),shotDirection(context,context?.visibleNames)].filter(Boolean).join('\n\n');
    const prompt=style?.prompt?applyReferencePhotoStyle(cast,style,form,context?.emptyScene):cast;
    let outgoing;
    if(form){
      outgoing=new FormData();
      for(const [key,value] of info.body)outgoing.append(key,value);
      outgoing.set('prompt',prompt);
    }else outgoing=JSON.stringify({...info.data,prompt});
    const headers=new Headers(info.headers);
    headers.delete('content-length');
    if(info.envelope){
      outgoing=await packReferenceImageProxy(info.envelope,outgoing);
      headers.set('content-type','application/json');
    }else if(form)headers.delete('content-type');
    else headers.set('content-type','application/json');
    record.prompt=prompt;
    if(style?.prompt){record.photoStyle=style.label;record.message+=context?.channel==='offline'?' 已应用线下拍法。':' 已应用线上拍法。';}
    const base=info.req?new Request(info.req,{...init,body:outgoing,headers}):input;
    return passThrough(base,info.req?undefined:{...init,body:outgoing,headers},record);
  }
  async function passThrough(input,init,record){
    if(!record)return fetchBase(input,init);
    offlineCheck?.noteImage(record.prompt,record.count?'原生单图生图请求':'原生文字生图请求');
    record.stage='requesting';
    record.sentCount=record.count;
    engine.report(record);
    try{
      const response=await fetchBase(input,init);
      record.httpStatus=response.status;
      if(response.headers.get('x-roche-reference-error')==='true'){
        Object.assign(record,{state:'blocked',stage:'validation',sentCount:0});
        record.message+=' 本机参考保护已拦截；这不是生图站返回的错误。';
      }else if(!response.ok||response.headers.get('x-ai-proxy-error')==='true'){
        Object.assign(record,{state:'failed',stage:'interface'});
        record.message=(await responseError(response))+'。'+record.message;
      }else{
        let data;try{data=await response.clone().json();}catch{}
        if(hasImage(data))forwarded(record,response);
        else{
          Object.assign(record,{state:'unknown',stage:'format'});
          record.message+=' 接口已响应，暂未识别到图片数据。';
        }
      }
      engine.report(record);return response;
    }catch(error){record.state='failed';record.stage='network';record.message+=' 网络请求中断，接口结果未知。';engine.report(record);throw error;}
  }
  async function hooked(input, init) {
    if (!active) return fetchBase(input,init);
    if(album){let catalog;try{catalog=await album.inspect(input,init);}catch{}if(catalog)return album.forward(catalog,fetchBase);}
    if(offlineCheck){let check;try{check=await offlineCheck.inspect(input,init);}catch{}if(check)return offlineCheck.forward(check,input,init,fetchBase);}
    if(annotateGroup){let prepared;try{prepared=await annotateGroup(input,init);}catch{}if(prepared)return fetchBase(prepared.input,prepared.init);}
    let info;
    try{info=await inspect(input,init);}catch{if(protecting()&&await referenceImageRequest(input,init))return blocked('无法读取本次图片请求的参考图。');return fetchBase(input,init);}
    if(!info){
      let plain,prepared;try{plain=await inspectPlain(input,init);if(plain)prepared=preparePlain(plain);}catch{}
      const record=plain?.record;
      if(record)record.job=prepared?.context?.job;
      if(prepared?.body)info=prepared;
      else {
        if(record&&(prepared?.context?.scoped||prepared?.sceneOnly&&prepared.context?.nativeLockOff)){
          record.entity='当前场景';
          record.mode='无人物参考';
          record.source=prepared.context.source;
          record.message=prepared.context.noIdentity?(prepared.context.decision||record.message):'本次按场景文字生成。';
        }
        if(record&&prepared?.reason)record.message+=' '+prepared.reason+'。';
        if(record&&referenceOnlineScene(record.prompt).labels.length&&!prepared?.context?.scoped)
          return blocked('未能确认这张图对应的聊天和出镜人物',record.prompt);
        if(prepared?.blocked||!prepared?.sceneOnly&&protecting()&&await referenceImageRequest(input,init))return blocked(prepared?.reason||'这次请求没有可确认的多图参考。',record?.prompt);
        const style=selectedStyle(prepared?.context);
        if(record&&(style?.prompt||prepared?.context?.shot||/\[\[RR-SHOT:/i.test(record.prompt)||castPrompt(record.prompt,prepared?.context)!==record.prompt))
          return styleNative(input,init,plain,record,style,prepared?.context);
        return passThrough(input,init,record);
      }
    }
    const originals=[...info.body.getAll('image'),...info.body.getAll('image[]')].filter(x=>x instanceof Blob);
    const converted=Boolean(info.context),prompt=String(info.body.get('prompt')||'');
    const requestContext=info.context||resolveContext?.(prompt);
    if(!converted){
      if(requestContext?.paired||requestContext?.scoped||requestContext?.noIdentity){if(requestContext.blocked)return blocked(requestContext.reason,prompt);info.context=requestContext;}
    }
    if(referenceOnlineScene(prompt).labels.length&&!info.context?.scoped)
      return blocked('未能确认这张图对应的聊天和出镜人物',prompt);
    let sceneOnly=info.context?.noIdentity===true;
    const scoped=info.context?.scoped===true;
    if(!converted&&(!sceneOnly||scoped)&&originals.length!==1)return info.context?.paired||scoped||protecting()?blocked('原生图片数量不符合当前多图接入方式。',prompt):fetchBase(input,init);
    const hash=converted||sceneOnly&&!scoped?'':await digest(originals[0]);
    if(info.context?.paired&&!converted&&!sceneOnly){
      const ctx=info.context;
      const anchors=[ctx.anchorProfile,profiles()[ctx.anchorProfile.pairedPersonaId]];
      if(!anchors.some(p=>{const e=native().entities().find(e=>String(e.id)===String(p?.id));return p?.enabled&&p.boundDigest===hash&&e?.faceLock?.enabled===true&&e.faceLock.libraryItemId===p.libraryId;}))return blocked('原生图片与本对话双方的参考绑定不一致，未替换图片。',prompt);
    }
    const nativePrefixFor=p=>['Use the uploaded image as the primary identity and face reference.',
      'Apply the uploaded identity reference only to '+((p?.handle||p?.name)||'the intended main subject')+'.',
      'Preserve the same person: facial structure, eye shape, nose, lips, jawline, skin tone, hair identity cues, and distinctive marks.',
      'If the image contains multiple people, keep all other people visually distinct and do not copy the reference face onto them.',
      'Follow the written prompt for pose, clothing, scene, lighting, and style, but do not replace the person with a different face.'].join(' ');
    if(scoped&&!converted){
      const anchor=info.context.anchorPerson, lock=anchor?.faceLock;
      const profile=anchor&&profiles()[String(anchor.id)];
      const image=native().identityImage?.(lock?.libraryItemId);
      let matches=lock?.libraryItemId&&profile?.libraryId===lock.libraryItemId&&profile.boundDigest===hash;
      if(!matches&&typeof image==='string'&&/^data:image\/[\w+.-]+;base64,/.test(image)){
        try{matches=await digest(new Blob([decode(image.slice(image.indexOf(',')+1))]))===hash;}catch{}
      }
      const hasNativePrefix=prompt.startsWith('Use the uploaded image as the primary identity and face reference.');
      if(!matches||lock?.enabled!==true||(hasNativePrefix&&!prompt.startsWith(nativePrefixFor(anchor)+'\n\n')))
        return blocked('原生锁脸图与本次发图来源不一致，无法安全替换。',prompt);
    }
    offlineCheck?.noteImage(prompt,'原生锁脸生图请求');
    const all=info.context?[info.context.profile]:Object.values(profiles()).filter(p=>p.enabled&&p.boundDigest===hash);
    if(!all.length){
      if(protecting())return blocked('本次锁脸图未匹配已启用的参考设置。',prompt);
      const style=selectedStyle(requestContext);
      const record={time:Date.now(),entity:'原生锁脸（未匹配多图配置）',mode:'未使用多图增强',count:originals.length,state:'running',prompt,job:requestContext?.job,message:'原生提交的锁脸图与已启用的多图绑定不一致，本次保留原生请求。请在目标角色中套用并保存参考设置。'};
      if(style?.prompt)return styleNative(input,init,info,record,style);
      return passThrough(input,init,Object.values(profiles()).some(p=>p.enabled)?record:null);
    }
    const candidates=sceneOnly||converted||info.context?.paired||scoped?all:all.filter(p=>{
      const person=native().entities().find(e=>String(e.id)===p.id);
      const hasTarget=prompt.includes('Apply the uploaded identity reference only to ');
      return person?.faceLock?.enabled!==false && person?.faceLock?.libraryItemId===p.libraryId && (!hasTarget||prompt.includes('Apply the uploaded identity reference only to '+(person.handle||person.name)+'.'));
    });
    if(candidates.length!==1)return blocked('无法唯一确认这次锁脸对应的角色，请检查角色名称和锁脸绑定。',prompt);
    const profile=candidates[0], person=profile&&native().entities().find(e=>String(e.id)===profile.id);
    const onlineSingle=requestContext?.channel==='online'&&String(requestContext.profile?.id)===String(profile?.id);
    // A unique native anchor already identifies the character, even if a pending
    // row has not become visible yet. Keep that identity; never infer user from it.
    const nativeAnchorFallback=!sceneOnly&&profile.pairedPersonaId&&!info.context?.paired&&!scoped&&!onlineSingle;

    if(nativeAnchorFallback){
      const pairedUser=native().entities().find(e=>String(e.id)===String(profile.pairedPersonaId));
      const names=[pairedUser?.name,pairedUser?.handle,...String(profiles()[profile.pairedPersonaId]?.subjectAliases||'').split(/[,，\n]/),'user','用户'].filter(Boolean);
      if(typeof referenceNameMentions==='function'&&referenceNameMentions(prompt,names).length)return blocked('场景含 user，但缺少本次会话来源，未将角色参考套给 user。',prompt);
    }
    // Remove only the exact wrapper generated by this supported Roche build.
    // The user's scene, positive/negative prompts and character instructions remain intact.
    const prefixPeople=info.context?.paired?native().entities().filter(e=>[String(info.context.anchorPerson.id),info.context.anchorProfile.pairedPersonaId].includes(String(e.id))):[scoped?info.context.anchorPerson:person];
    const nativePrefix=prefixPeople.filter(Boolean).map(nativePrefixFor).find(p=>prompt.startsWith(p+'\n\n'));
    let scenePrompt=referenceOnlineScene(referenceSceneCast(nativePrefix?prompt.slice(nativePrefix.length+2):prompt).scene).scene;
    if(scoped&&info.context.removeTags){
      const tags=info.context.removeTags.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const scene=info.context.scene.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      scenePrompt=scenePrompt.replace(new RegExp('(^|, )'+tags+', (?=(?:\\(weather: [^)]*\\), )?'+scene+'(?:, Avoid: |$))'),'$1');
    }
    const shot=(info.context||requestContext)?.shot;
    const selected=info.context?.subjects||[{profile,person}];
    const withCues=shot?referenceShotSubjects(shot,selected):selected;
    const crop=withCues.length===1?referenceExplicitParts(info.context?.scene||scenePrompt):[];
    const subjects=crop.length
      ? [{...withCues[0],cue:{name:withCues[0].cue?.name||withCues[0].person.name,parts:crop}}]
      : withCues;
    const separate=info.context?.paired&&(subjects.length===2||info.context.otherPeople||String(person.id)!==String(info.context.anchorPerson.id));
    const useBoard=Boolean(boardMode?.()&&makeBoard);
    const maskScene=(info.context||requestContext)?.scene||scenePrompt;
    let plan;
    try{plan=sceneOnly?{references:[],prompt:scoped||info.context.nativeLockOff?scenePrompt:[profile.stylePrompt,info.context.scene].filter(Boolean).join('\n\n')}:
      scoped?engine.planSubjects(scenePrompt,subjects,useBoard,maskScene):separate?engine.planSubjects(info.context.scene,subjects,useBoard,maskScene):
        engine.plan(scenePrompt,{},'',{maskScene,cue:subjects[0]?.cue,rocheReferenceProfile:{...profile,identityMode:'always'},faceLockTargetName:person.handle||person.name});}
    catch{return blocked('人物参考设置无法读取，请重新保存双方的参考设置。',prompt);}
    let decision=info.context?.decision||'';
    const omittedMasks=!sceneOnly&&!plan.references.some(r=>r.role!=='style')&&subjects.some(s=>{
      const lib=s.profile.maskLibrary;
      return lib&&(lib.mode==='off'||lib.mode!=='legacy'&&lib.items?.length)&&
        (!s.cue?.parts?.length||s.cue.parts.some(p=>['scene','face','mask'].includes(p)));
    });
    if(omittedMasks)plan.prompt+='\n\nRespect the requested head coverage. Do not copy a mask from an unrelated photo or style reference.';
    const noMatchingPartImages=!sceneOnly&&!plan.references.length&&(omittedMasks||subjects.some(subject=>subject.cue));
    const useAppearanceText=noMatchingPartImages&&subjects.some(subject=>subject.profile.appearance?.trim());
    if(noMatchingPartImages){
      sceneOnly=true;
      decision=useAppearanceText?'已保留场景和人物外貌描述，本次提交文字生图':'已确认出镜人物，本次按场景描述提交文字生图';
    }
    if(!plan.references.length&&!sceneOnly)return failure('此角色的参考图为空，已停止生成。');
    const style=selectedStyle(info.context||requestContext);
    const cueNames=[...subjects.map(subject=>subject.cue?.name).filter(Boolean),...(info.context?.visibleNames||[])];
    plan.prompt=[castPrompt(plan.prompt,info.context),shotDirection(info.context||requestContext,cueNames)].filter(Boolean).join('\n\n');
    if(style?.prompt)plan.prompt=applyReferencePhotoStyle(plan.prompt,style,plan.references.some(ref=>ref.role==='identity'),info.context?.emptyScene);
    const channel=(info.context||requestContext)?.channel;
    const portraitOwner=subjects[0]?.profile;
    const mistActive=!sceneOnly&&portraitOwner?.enabled&&portraitOwner.portraitDetails?.tone==='mist'&&
      (channel==='offline'||channel==='online'&&portraitOwner.portraitDetails.online);
    if(!sceneOnly&&typeof portraitPrompt==='function')
      plan.prompt=portraitPrompt(plan.prompt,portraitOwner,channel,plan.references);
    let attachments=plan.references;
    if(plan.board){
      try{attachments=[await makeBoard(plan.references),...plan.references.filter(ref=>ref.role==='style')];}
      catch{return blocked('参考板中的图片无法读取，请检查人物参考图或选择逐张提交。',prompt);}
    }
    let sceneData;
    if(sceneOnly){
      const allowed=['model','prompt','size','n','quality','background','output_format','output_compression','moderation','user','response_format'];
      if([...info.body.keys()].some(k=>!allowed.includes(k)&&!['image','image[]','input_fidelity'].includes(k)))return blocked('无人参考场景包含尚未适配的图片编辑参数，未更改请求。',prompt);
      sceneData={};for(const k of allowed)if(info.body.has(k))sceneData[k]=['n','output_compression'].includes(k)?Number(info.body.get(k)):String(info.body.get(k));sceneData.prompt=plan.prompt;
      const destination=new URL(info.target);destination.pathname=destination.pathname.replace(/\/edits\/?$/,'/generations');info.target=destination.href;
      if(info.envelope)info.envelope={...info.envelope,url:info.target};else info.url=info.target;
    }
    // Include credentials only in this short-lived in-memory key; never put them in logs or storage.
    const imageField=field()==='image[]'?'image[]':'image';
    const signature=JSON.stringify([info.target,prompt,subjects.map(s=>[s.profile.id,s.profile.updatedAt]),info.context?.anchorProfile?.updatedAt,plan.prompt,imageField,info.envelope?.headers||[...info.headers],[...info.body].filter(([key])=>!['image','image[]','prompt'].includes(key))]);
    if(pending.has(signature)) return (await pending.get(signature)).clone();
    const primaryCount=plan.references.filter(r=>r.role==='identity'&&r.primary).length;
    const selectedMasks=plan.references.filter(r=>r.maskNote).map(r=>(r.subjectName||person?.name||'')+' '+r.maskNote);
    const decisionPrefix=(decision?decision+'。':'')+(selectedMasks.length?'面具库 · '+selectedMasks.join('、')+'。':omittedMasks?'已排除不适用的面具图，未附人物图。':'');
    const record={time:Date.now(),entity:sceneOnly?'当前场景':subjects.map(s=>s.person.name||s.person.handle).join(' + '),count:attachments.length,mode:sceneOnly?'无人物参考':info.context?.paired?(subjects.length===2?'双人分别参考':info.context.otherPeople?'其他人物同场，仅附已绑定人物参考':String(person.id)!==String(info.context.anchorPerson.id)?'user 单人参考':'角色单人参考'):`锁脸多图（主参考 ${primaryCount} 张）`,source:info.context?.source||(nativeAnchorFallback?'原生锁脸图片及角色绑定；来源未确认，只使用原生绑定角色，未追加 user':'原生锁脸图片及角色绑定'),state:'running',stage:'preparing',job:(info.context||requestContext)?.job,message:decisionPrefix+'正在准备图片请求。',presetLabel:subjects.map(s=>(s.person.name||s.person.handle)+'：'+(presetLabel?.(s.profile)||'自定义参考设置')).join('；'),references:attachments.map(ref=>({...ref})),prompt:plan.prompt};
    if(noMatchingPartImages){
      record.entity=subjects.map(s=>s.person.name||s.person.handle).join(' + ');
      if(useAppearanceText)record.mode='文字生图（含外貌描述）';
    }
    if(plan.references.some(r=>r.role==='appearance'))record.mode=plan.references.some(r=>r.role==='identity')?'分人物使用外貌和身份参考':'只参考长相';
    else if(plan.references.some(r=>r.role==='detail')&&!plan.references.some(r=>r.role==='identity'))record.mode='可见部位参考';
    else if(plan.references.length&&plan.references.every(r=>r.role==='style'))record.mode='仅画风参考';
    if(plan.board){record.mode='双人参考板';record.referenceCount=plan.references.filter(ref=>ref.role!=='style').length;}
    if(style?.prompt)record.photoStyle=style.label;
    if(mistActive)record.photoStyle=[record.photoStyle,'轻雾随拍'].filter(Boolean).join(' · ');
    if(style?.composition)record.composition=style.composition;
    engine.report(record);
    const task=(async()=>{
      try{
        const body=new FormData();for(const [key,value] of info.body) if(!['image','image[]','prompt'].includes(key)) body.append(key,value);
        body.append('prompt',plan.prompt);
        for(let i=0;i<attachments.length;i++){
          const ref=attachments[i],m=ref.image.match(/^data:(image\/[\w+.-]+);base64,(.*)$/s);
          if(!m)throw Error('invalid-ref');
          body.append(imageField,new Blob([decode(m[2])],{type:m[1]}),`reference-${i+1}-${ref.part||ref.role}.${m[1]==='image/jpeg'?'jpg':m[1]==='image/webp'?'webp':'png'}`);
        }
        let requestBody=sceneOnly?JSON.stringify(sceneData):body,headers=info.headers;
        if(info.envelope){
          requestBody=await packReferenceImageProxy(info.envelope,requestBody);
        }else{headers.delete('content-type');headers.delete('content-length');if(sceneOnly)headers.set('content-type','application/json');}
        if(!active)throw Error('inactive');
        const signal=init?.signal||info.req?.signal;if(signal?.aborted)throw new DOMException('Aborted','AbortError');
        const base=info.req?new Request(info.url,new Request(info.req,{...init,body:requestBody,headers})):info.url;
        Object.assign(record,{stage:'requesting',sentCount:attachments.length});
        if(attachments.length)record.imageField=imageField;
        engine.report(record);
        const response=await fetchBase(base,info.req?undefined:{...init,body:requestBody,headers});
        record.httpStatus=response.status;
        if(!response.ok||response.headers.get('x-ai-proxy-error')==='true'){record.stage='interface';throw Error(await responseError(response));}
        record.stage='format';
        let data;try{data=await response.clone().json();}catch{throw Error('invalid-result');}
        if(!hasImage(data))throw Error('no-image');
        record.message=decisionPrefix+`本次请求附带 ${attachments.length} 张图片。`;
        forwarded(record,response);engine.report(record);return response;
      }catch(error){
        const details=record.stage==='interface'?error.message:record.stage==='format'?'接口已响应，返回内容没有可识别的图片':record.stage==='requesting'?'网络请求中断，接口结果未知':'本机准备请求时失败';
        if(record.stage==='requesting')record.stage='network';
        else if(record.stage==='preparing')record.stage='validation';
        record.state='failed';record.message=details+'。未自动重发。'+decisionPrefix;engine.report(record);
        // Roche's current implementation retries most statuses without images. 403 stops that fallback locally.
        return failure(record.message);
      }
    })();pending.set(signature,task);
    try{return(await task).clone();}finally{pending.delete(signature);}
  }
  return {fetch:hooked,digest,dispose(){active=false;pending.clear();offlineCheck?.dispose();}};
}

// Resolve program chunks referenced by this same-origin page, without pinning a build hash.
async function discoverRocheCores({entries,document,href,fetch}) {
  const page=new URL(href),cores=new Set(),sources=new Set();
  function asset(value,base=href){
    try{const url=new URL(value,base);return url.origin===page.origin&&/^\/assets\/[\w.-]+\.js$/.test(url.pathname)?url.href:null;}catch{return null;}
  }
  function add(value,base){
    const url=asset(value,base);if(!url)return;
    if(/\/ai-core-[\w-]+\.js$/.test(new URL(url).pathname))cores.add(url);
    else if(/\/(?:index|App|access-bootstrap|verifiedRuntime|ContactEdit|PersonaEdit|PersonaArchive|ChatSettings|ChatSettingsIdentity|GalleryApp|PluginHost)-[\w-]+\.js$/.test(new URL(url).pathname))sources.add(url);
  }
  for(const entry of entries)add(entry.name);
  for(const node of document.querySelectorAll('script[type="module"][src],link[rel="modulepreload"][href]'))add(node.src||node.href);
  if(cores.size)return [...cores].reverse();
  // Safari may evict early resources from its timing buffer. Read only known page
  // entry chunks, then follow their explicit same-origin JavaScript references.
  const seen=new Set();
  while(sources.size&&seen.size<16&&!cores.size){
    const url=[...sources].find(u=>!seen.has(u));if(!url)break;seen.add(url);
    try{
      const response=await fetch(url,{cache:'force-cache',credentials:'same-origin'});
      if(!response.ok)continue;
      const text=await response.text();if(text.length>6000000||/^\s*</.test(text))continue;
      for(const match of text.matchAll(/["'`]((?:\.\.?\/|\/?assets\/)[^"'`\s<>]+\.js)["'`]/g))add(match[1],url);
    }catch{}
  }
  return [...cores].reverse();
}

function createRocheReferencePresets({cleanProfile,persist,initial=[],newId=()=>crypto.randomUUID()}) {
  const banks=new Map(),queues=new Map(),maxPresets=20;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const title=value=>String(value||'').trim().slice(0,80);
  const sameName=(a,b)=>title(a).normalize('NFKC').toLowerCase()===title(b).normalize('NFKC').toLowerCase();
  function cleanItems(items){
    if(!Array.isArray(items)||items.length>maxPresets)throw Error('每个角色最多保存 20 个参考预设。');
    const ids=new Set(),names=[];
    return items.map(item=>{
      if(!item||typeof item.id!=='string'||!item.id||item.id.length>128||ids.has(item.id))throw Error('预设编号无效或重复。');
      const name=title(item.name);if(!name||names.some(n=>sameName(n,name)))throw Error('预设名称为空或重复。');
      const profile=cleanProfile(item.profile);if(!profile.identityImages.length)throw Error('参考预设至少需要一张人物图。');
      ids.add(item.id);names.push(name);return{id:item.id,name,profile,updatedAt:Number(item.updatedAt)||Date.now()};
    });
  }
  for(const [owner,items]of initial)banks.set(String(owner),cleanItems(items));
  const list=owner=>clone(banks.get(String(owner))||[]);
  function change(owner,fn){
    owner=String(owner);const task=(queues.get(owner)||Promise.resolve()).catch(()=>{}).then(async()=>{
      const result=fn(list(owner)),checked=cleanItems(result.items);
      await persist(owner,checked);banks.set(owner,checked);return clone(result.value);
    });queues.set(owner,task);return task.finally(()=>{if(queues.get(owner)===task)queues.delete(owner);});
  }
  async function put(owner,{id,name,profile}){
    name=title(name);if(!name)throw Error('请给预设起一个名称。');
    const checked=cleanProfile(profile);if(!checked.identityImages.length)throw Error('请先添加人物参考图，再保存预设。');
    return change(owner,items=>{
      const at=id?items.findIndex(p=>p.id===id):-1;if(id&&at<0)throw Error('这个预设已不存在，请重新选择。');
      if(items.some(p=>p.id!==id&&sameName(p.name,name)))throw Error('已有同名预设，请选择它并点「更新所选预设」，或换一个名称。');
      const item={id:id||newId(),name,profile:checked,updatedAt:Date.now()};if(at<0)items.push(item);else items[at]=item;
      return {items,value:item};
    });
  }
  const remove=(owner,id)=>change(owner,items=>{if(!items.some(p=>p.id===id))throw Error('这个预设已不存在。');return{items:items.filter(p=>p.id!==id),value:true};});
  function prepareImport(groups,allowed){
    if(groups===undefined)return [];
    if(!Array.isArray(groups)||groups.length>500)throw Error('参考预设备份格式不正确。');
    const seen=new Set();return groups.map(group=>{
      if(typeof group?.ownerId!=='string'||!group.ownerId||group.ownerId.length>240||seen.has(group.ownerId))throw Error('预设所属角色编号无效或重复。');
      seen.add(group.ownerId);return {ownerId:group.ownerId,presets:cleanItems(group.presets)};
    }).filter(group=>allowed.has(group.ownerId));
  }
  async function importPrepared(groups){
    let saved=0;for(const group of groups){await change(group.ownerId,()=>({items:group.presets,value:true}));saved+=group.presets.length;}return saved;
  }
  return {list,put,remove,maxPresets,prepareImport,importPrepared,exportLibraries:()=>[...banks].map(([ownerId,presets])=>({ownerId,presets:clone(presets)}))};
}

// Match the actual pending native image record, never the currently open chat.
function referenceNames(person,profiles){
  const profile=profiles[String(person?.id)];
  const names=[person?.name,person?.handle,...String(profile?.subjectAliases||'').split(/[,，\n]/)]
    .map(name=>String(name||'').normalize('NFKC').trim()).filter(Boolean);
  const nameField=/^\s*(?:[-*#]+\s*)?(?:\*\*)?(?:name|full name|nicknames?|aliases|alias|call[- ]?sign|姓名|全名|昵称|别名|代号|呼号)(?:\s*\([^\r\n()]{1,28}\))?\s*(?:\*\*)?\s*:\s*([^\r\n]{1,160})/gim;
  for(const text of [person?.persona,person?.bio,profile?.appearance]){
    if(typeof text!=='string')continue;
    for(const match of text.slice(0,1200).normalize('NFKC').matchAll(nameField)){
      for(const value of match[1].split(/[,、]/)){
        const alias=value.replace(/^\*\*|\*\*$/g,'').replace(/\s*\([^()]*\)\s*$/,'').trim();
        if(/^[\p{L}\p{M}\p{N} ."“”‘’'-]{2,72}$/u.test(alias))names.push(alias);
      }
    }
  }
  const quoted=names.flatMap(name=>[...name.matchAll(/["“‘「『]([^"”’」』\r\n]{2,32})["”’」』]/g)].map(match=>match[1].trim()));
  return [...new Set([...names,...quoted].filter(Boolean))];
}
function referenceNameMentions(scene,names){
  const matches=[];
  for(const name of names){
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    for(const match of scene.matchAll(new RegExp('(^|[^a-z0-9])('+escaped+')(?=$|[^a-z0-9])','gi'))){
      const start=match.index+match[1].length;matches.push({name,start,end:start+match[2].length});
    }
  }
  return matches;
}
function referenceForeignMentions(scene,owners,others,profiles,extra=[]){
  const owned=referenceNameMentions(scene,[...owners.flatMap(p=>referenceNames(p,profiles)),...extra]);
  const found=[];
  for(const person of others){
    const mentions=referenceNameMentions(scene,referenceNames(person,profiles).filter(n=>n.length>=2));
    for(const mention of mentions){
      // A duplicate contact with the same name is not an additional subject.
      // Longer distinct names (Simon Price vs Simon) still remain a conflict.
      if(!owned.some(o=>o.start<=mention.start&&o.end>=mention.end))found.push({person,...mention});
    }
  }
  return found;
}
function referencePersonaForChat(store,chat){
  const users=store.personas||[];
  const local=String(chat?.localSettings?.myActivePersonaId||chat?.myActivePersonaId||'');
  // Mirror Roche's conversation override, then global persona fallback.
  return users.find(p=>String(p.id)===local)||users.find(p=>String(p.id)===String(store.activePersonaId))||users[0]||null;
}
function referencePairForChat(store,chat,profiles){
  const contact=chat&&(store.contacts||[]).find(p=>String(p.id)===String(chat.contactId||chat.id));
  if(!contact)return null;
  const stored=profiles[String(contact.id)]||{},source=stored.userSource|| (stored.pairedPersonaId?'fixed':'auto');
  const persona=source==='fixed'?(store.personas||[]).find(p=>String(p.id)===String(stored.pairedPersonaId)):source==='auto'?referencePersonaForChat(store,chat):null;
  const hasUser=persona&&profiles[String(persona.id)]?.enabled;
  if(source==='off'||source==='auto'&&!hasUser||source==='fixed'&&!stored.pairedPersonaId)return null;
  return {character:contact,base:{...stored,id:String(contact.id),pairedPersonaId:String(persona?.id||stored.pairedPersonaId||''),userSource:source},automatic:source==='auto'};
}
function referencePromptMatches(text,scene){
  return scene.length>=2&&(text===scene||text.endsWith(', '+scene)||text.endsWith('\n\n'+scene)||
    text.startsWith(scene+', Avoid: ')||text.includes(', '+scene+', Avoid: ')||text.includes('\n\n'+scene+', Avoid: '));
}

function referenceGroup(chat){return chat?.type==='group'||chat?.isGroup===true;}

function referenceSceneData(hit){
  const job=hit.row?.id==null?null:{id:String(hit.row.id),chatId:hit.bucketId,store:hit.collection};
  return {shot:referenceShot(hit.scene).shot,job};
}

function referenceShotSubjects(shot,subjects){
  if(!shot)return subjects;
  const normalize=value=>String(value||'').normalize('NFKC').trim().toLowerCase();
  const names=subjects.map(({person,profile,sceneRole,cueAliases})=>[
    ...referenceNames(person,{[person.id]:profile}),...(cueAliases||[]),sceneRole,sceneRole==='char'?'main character':''
  ].filter(Boolean).map(normalize));
  return subjects.map((subject,index)=>{
    const cue=shot.people.find(cue=>{
      const name=normalize(cue.name);
      return names[index].includes(name)&&names.filter(list=>list.includes(name)).length===1;
    });
    return cue?{...subject,cue}:subject;
  });
}

function referenceAvailability(person,profile){
  if(person?.faceLock?.enabled!==true&&profile?.referenceMode!=='appearance')return 'disabled';
  if(!profile?.identityImages?.length)return 'changed';
  if(person?.faceLock?.enabled!==true)return 'appearance';
  return person.faceLock.libraryItemId===profile.libraryId?'bound':'changed';
}

function nativeReferenceProfile(store,person){
  const lock=person?.faceLock;
  if(lock?.enabled!==true||!lock.libraryItemId)return null;
  const image=store.faceLockLibrary?.find(item=>String(item.id)===String(lock.libraryItemId))?.image;
  if(typeof image!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(image)||image.length>8*1024*1024)return null;
  return {id:String(person.id),enabled:true,libraryId:lock.libraryItemId,identityImages:[image],primaryIndices:[0]};
}

function onlineReferenceHint(store,context,profiles){
  const chatId=String(context?.conversationId||'');
  if(!chatId||chatId.startsWith('offline_')||/offline/i.test(String(context.source||'')))return '';
  const chat=store.conversations?.find(item=>String(item.id)===chatId);
  const personaId=context.userPersona?.id||(chat&&referencePersonaForChat(store,chat)?.id);
  const participants=new Set([context.contact?.id,personaId,chat?.contactId,
    ...(chat?.members||[]).map(member=>typeof member==='object'?member?.id:member)].filter(Boolean).map(String));
  const recent=[...(store.messages?.[chatId]||[]).slice(-18).filter(row=>row.type==='text').map(row=>String(row.text||'').slice(0,700)),
    String(context.latestUserMessage||'').slice(0,700)].join('\n').normalize('NFKC');
  const people=[...(store.contacts||[]),...(store.personas||[]).filter(person=>String(person.id)===String(personaId))];
  const names=people.filter(person=>profiles[String(person.id)]?.enabled||nativeReferenceProfile(store,person))
    .filter(person=>participants.has(String(person.id))||referenceNameMentions(recent,referenceNames(person,profiles).filter(name=>name.length>=2)).length)
    .slice(0,18)
    .map(person=>{
      const aliases=referenceNames(person,profiles).map(name=>name.replace(/[\[\]|：:]/g,'').slice(0,80)).filter(Boolean).slice(0,4);
      return aliases.length>1?aliases[0]+'（'+aliases.slice(1).join('、')+'）':aliases[0];
    }).filter(Boolean);
  return names.length?referenceOnlineCastInstruction(names):'';
}

function photoRequestPronoun(text){
  if(/别拍|不要|不用|合影|合照|一起|和我|跟我|和你|跟你|\b(?:do not|don't|together|both|our|group)\b/i.test(text))return '';
  const chinese=text.match(/^(?:(?:给我|能不能|可以|请|能|想看)\s*)?(?:拍|发|给我看|想看|看看|来)(?:给我)?\s*(?:一?\s*[张个幅])?\s*([你妳我])(?:现在|此刻|今天|本人|自己)?的(?:照片|自拍(?:照)?|近照|正脸照|半身照|全身照)/)
    ||text.match(/^(?:请|给我)?拍(?:一张|一下)?([你妳我])(?:本人|自己)?(?:吧|呀|啊|嘛)?[。！？.!?\s]*$/);
  if(chinese)return chinese[1]==='我'?'me':'you';
  return text.match(/\b(?:photo|pic(?:ture)?|portrait|selfie) of (you|me)\b/i)?.[1].toLowerCase()||'';
}

function recentPhotoSubjects(store,hit,findSubjects,count,singlePerson){
  if(count===0||count>4||!hit.row?.id)return [];
  const rows=store.messages?.[hit.bucketId]||[];
  const at=rows.findIndex(row=>row.id===hit.row.id);
  if(at<1)return [];
  const recent=rows.slice(Math.max(0,at-10),at).filter(row=>row.type==='text'&&Number(hit.row.timestamp)-Number(row.timestamp)<15*60*1000);
  const request=recent.findLast(row=>row.isMe===true);
  const requestText=String(request?.text||'').trim();
  if(!/拍|合照|照片|自拍|近照|正脸照|半身照|全身照|\b(?:photo|pic(?:ture)?|snap|selfie|portrait)\b/i.test(requestText))return [];
  const asked=findSubjects(requestText);
  if(asked.length)return asked.length===(count??(singlePerson?1:null))?asked:[];
  if(singlePerson&&hit.chat&&!referenceGroup(hit.chat)){
    const pronoun=photoRequestPronoun(requestText);
    const subject=pronoun==='you'?(store.contacts||[]).find(p=>String(p.id)===String(hit.chat.contactId||hit.chat.id)):
      pronoun==='me'?referencePersonaForChat(store,hit.chat):null;
    if(subject)return [subject];
  }
  if(!count)return [];
  // Resolve an omitted object or a pronoun only from a nearby clear list.
  if(!/他们|她们|那[两三四]个|\b(?:them|those (?:two|three|four))\b|^(?:偷偷|悄悄)?拍(?:一张|一下)?[！!。.]?$/i.test(requestText))return [];
  const before=recent.slice(0,recent.indexOf(request)).reverse();
  for(const row of before){
    const people=findSubjects(String(row.text||''));
    if(people.length>1)return people.length===count?people:[];
  }
  return [];
}

function resolveScopedReference(store,hit,profiles){
  const parsed=referenceOnlineScene(referenceSceneCast(hit.scene).scene),scene=parsed.scene;
  const onlineChat=!hit.album;
  const activePersona=referencePersonaForChat(store,hit.chat);
  const directChat=onlineChat&&hit.chat&&!referenceGroup(hit.chat);
  const contactId=directChat?String(hit.chat.contactId||hit.chat.id):'';
  const personaIds=new Set([activePersona?.id,hit.id,...(hit.chat?.members||[]).map(member=>typeof member==='object'?member?.id:member)].filter(Boolean).map(String));
  const people=[...(store.contacts||[]),...(store.personas||[]).filter(person=>!onlineChat||personaIds.has(String(person.id)))];
  const anchorPerson=people.find(p=>String(p.id)===hit.id);
  const overrides=hit.chat?.localSettings?.memberOverrides||{};
  const count=referenceScenePeopleCount(scene);
  const directSelfie=contactId&&!count.conflict&&(count.count==null||count.count===1)&&
    /\bselfie\b|自拍/i.test(scene)&&!(/\b(group selfie|with friends|together|both)\b|合照|合影/i.test(scene));
  function roles(person,marker=false){
    if(!directChat)return [];
    if(String(person.id)===contactId)return ['main character','the main character','主角',...(marker?['char']:[])];
    if(person===activePersona)return ['user','the user','用户'];
    return [];
  }
  const names=p=>[...referenceNames(p,profiles),...roles(p),String(overrides[p.id]?.nickname||'').normalize('NFKC').trim()].filter(Boolean);
  const roster=new Set(people.flatMap(names));
  function visibleText(text){
    let visible=String(text).normalize('NFKC');
    for(const name of roster){
    const n=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      visible=visible.replace(new RegExp("(?:taken|shot|photographed) by "+n+"(?=$|[^a-z0-9])|"+n+"(?:['’]s)? (?:is )?(?:POV|point of view|behind the camera)|(?:由|让)\\s*"+n+"\\s*(?:拍摄|拍照)",'gi'),' ')
      .replace(new RegExp("(^|[^a-z0-9])"+n+"(?=\\s+(?:sends?|shares?|posts?)\\s+(?:a|the)\\s+(?:photo|picture|portrait)|\\s*(?:发|发送|分享)(?:给我|了|一张|张))",'gi'),'$1')
      .replace(new RegExp("(^|[^a-z0-9])"+n+"(?=\\s+(?:(?:takes?|snaps?|captures?)\\s+(?:(?:a|the|this)\\s+)?(?:(?:candid|quick|phone|handheld)\\s+){0,3}(?:photos?|pictures?|shots?)|photographs)\\b)",'gi'),'$1')
      .replace(new RegExp("(?:without|except|not including) "+n+"(?=$|[^a-z0-9])|"+n+" (?:is not visible|is absent|off.screen)|(?:没有|不含|不包括)\\s*"+n,'gi'),' ')
      .replace(new RegExp(n+"['’]s (?:hoodie|shirt|jacket|room|bedroom|car|house|phone|camera)\\b",'gi'),' ');
    }
    return visible;
  }
  function matchesIn(visible,preferred=''){
    const mentions=people.flatMap(person=>referenceNameMentions(visible,names(person)).map(m=>({...m,person})));
    const longest=mentions.filter(m=>!mentions.some(o=>o.start<=m.start&&o.end>=m.end&&o.end-o.start>m.end-m.start));
    // In a solo selfie, a matching contact in the actual conversation can
    // disambiguate copies of the same character elsewhere in the address book.
    const matches=preferred?longest.filter(m=>String(m.person.id)===preferred||
      !longest.some(o=>String(o.person.id)===preferred&&o.start===m.start&&o.end===m.end)):longest;
    const duplicate=matches.some(m=>matches.some(o=>o.person!==m.person&&o.start===m.start&&o.end===m.end));
    const targets=[...new Map(matches.sort((a,b)=>a.start-b.start).map(({person})=>[String(person.id),person])).values()];
    return {targets,duplicate};
  }
  const visible=visibleText(scene);
  const {targets:named,duplicate}=matchesIn(visible,directSelfie?contactId:'');
  const onlyMentionedOffCamera=person=>!named.includes(person)&&referenceNameMentions(scene.normalize('NFKC'),names(person)).length>0;
  let targets=[...named];
  // A full-body exclusion is compatible with a visible hand. Still respect
  // independent no-person instructions, including when old cast tags remain.
  const visibilityText=referencePartialHand(scene)?scene.replace(referenceFullFrameExclusion,' '):scene;
  const excludesPerson=/\b(no people|no person|no humans|without people|empty scene|landscape only)\b|无人|没有人物|纯风景/i.test(visibilityText);
  const sceneData=referenceSceneData(hit);
  function resolveLabels(labels){
    const matches=labels.map(label=>people.filter(person=>[...names(person),...roles(person,true)].some(name=>name.toLowerCase()===label.normalize('NFKC').toLowerCase())));
    if(matches.some(owners=>owners.length!==1))return [];
    const resolved=[...new Set(matches.flat())];
    return resolved.length===labels.length?resolved:[];
  }
  const fits=cast=>cast.length&&!count.conflict&&(count.count==null||cast.length===count.count)&&named.every(person=>cast.includes(person))&&!cast.some(onlyMentionedOffCamera);
  const marked=resolveLabels(parsed.labels);
  const markedCastFits=onlineChat&&fits(marked);
  const markedEmpty=parsed.labels.some(label=>/^none$/i.test(label));
  if(!duplicate&&!excludesPerson){
    if(markedCastFits)targets=marked;
    if(!markedCastFits&&!markedEmpty&&sceneData.shot){
      const shotCast=resolveLabels(sceneData.shot.people.map(person=>person.name));
      if(fits(shotCast)&&(!named.length||count.count===shotCast.length))targets=shotCast;
    }
    if(onlineChat&&!targets.length&&!markedEmpty){
      const singlePerson=!count.conflict&&(count.count===1||count.count==null&&
        /\b(?:solo|portrait|(?:a|an) (?:[a-z-]+ ){0,4}(?:man|woman|person))\b|单人|独照|人像/i.test(visible)&&
        !/\b(?:group|couple|together|and another|other (?:people|men|women|person))\b|双人|合照|多人/i.test(visible));
      targets=recentPhotoSubjects(store,hit,text=>{
        const match=matchesIn(visibleText(text));
        return match.duplicate?[]:match.targets;
      },count.count,singlePerson).filter(person=>!onlyMentionedOffCamera(person));
    }
  }
  const selfie=/\bselfie\b|自拍/i.test(visible)&&!(/\b(selfie of|group selfie|with friends)\b|合照|合影/i.test(visible)||count.count>1);
  if(!targets.length&&anchorPerson&&!markedEmpty&&
      (selfie||hit.album&&/\b(?:the )?album owner\b|相册主人/i.test(visible)))targets.push(anchorPerson);
  const subjects=[];
  const descriptions=[];
  const inactive=[];
  const base={scoped:true,anchorPerson,scene,source:hit.source,channel:'online',...sceneData,nativeLockOff:Boolean(anchorPerson&&anchorPerson.faceLock?.enabled!==true)};
  if(!excludesPerson&&!duplicate&&targets.length>(onlineChat?4:2)&&onlineChat)return {...base,blocked:true,reason:'本次确认了超过四位出镜人物，一张图最多可分别使用四人的参考'};
  const clearCast=!excludesPerson&&!duplicate&&targets.length<=(onlineChat?4:2)&&!count.conflict&&!(count.count!=null&&count.count<targets.length);
  if(clearCast){
    for(const person of targets){
      const stored=profiles[String(person.id)];
      const profile=stored?.enabled?stored:onlineChat?nativeReferenceProfile(store,person):null;
      const appearance=profile?.appearance||(onlineChat&&Array.isArray(person.tags)?person.tags.join(', ').slice(0,1600):'');
      const availability=profile?.enabled?referenceAvailability(person,profile):'disabled';
      if(availability==='disabled'){
        if(stored?.enabled&&person.faceLock?.enabled!==true)inactive.push(person.handle||person.name);
        if(appearance)descriptions.push({name:person.name||person.handle,appearance});
        continue;
      }
      if(availability==='changed')
        return {...base,blocked:true,reason:(person.handle||person.name)+' 的参考绑定已改变，请重新保存参考设置'};
      subjects.push({person,profile:{...profile,appearance},cueAliases:roles(person,true)});
    }
  }
  const carriesOwner=subjects.some(s=>s.person===anchorPerson);
  const decision=subjects.length?'按画面中的 '+subjects.map(s=>s.person.handle||s.person.name).join('、')+' 匹配参考':
    excludesPerson?'本次为无人画面，使用原生场景生成':targets.length&&clearCast?'这些出镜人物没有可用的参考图，按画面生成':'未能确认出镜人物，按画面生成';
  const inactiveNote=inactive.length?'。'+inactive.join('、')+' 的原生锁脸已关闭。想继续附图，可在对应人物设置里选「只参考长相」':'';
  return {...base,subjects,descriptions,profile:subjects[0]?.profile,person:subjects[0]?.person,noIdentity:!subjects.length,
    emptyScene:onlineChat&&excludesPerson,
    removeTags:!carriesOwner&&Array.isArray(anchorPerson?.tags)?anchorPerson.tags.join(', '):'',
    visibleNames:onlineChat&&clearCast?targets.map(person=>person.name||person.handle).filter(Boolean):[],
    decision:decision+inactiveNote};
}

function resolveReferenceContext(store, finalPrompt, profiles, album) {
  const text=String(finalPrompt||'').trim(), hits=[];
  const entities=[...(store.contacts||[]),...(store.personas||[])];
  const matches=scene=>referencePromptMatches(text,scene);
  const named=(scene,name)=>{
    name=String(name||'').trim();if(name.length<2)return false;
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp('(^|[^a-z0-9])'+escaped+'(?=$|[^a-z0-9])','i').test(scene);
  };
  function add(row,id,source,chatId){
    const sourceChat=String(row.chatId||row.conversationId||chatId||'');
    const chat=(store.conversations||[]).find(c=>String(c.id)===sourceChat.replace(/^offline_/,''));
    const group=referenceGroup(chat)&&source==='聊天待生成图片'&&!sourceChat.startsWith('offline_');
    const rendering=source==='聊天待生成图片'&&!sourceChat.startsWith('offline_')&&
      row.content==='PENDING'&&String(row.text||'').startsWith('[正在绘制] ');
    // Roche updates the rendering text on retry, while the original timestamp
    // and saved prompt can still describe the first generation.
    const scene=String(rendering?row.text.slice('[正在绘制] '.length):row.prompt||'').trim();if(!matches(scene))return;
    if(scene.length<12&&!rendering&&!referencePairForChat(store,chat,profiles))return;
    // Failed/old records must not claim a new unrelated request.
    const stamp=Number(row.timestamp);if(!stamp||!rendering&&Date.now()-stamp>10*60*1000||stamp>Date.now()+60000)return;
    hits.push({row,id:String(id||''),scene,source:group?'群聊生图':source,chatId:sourceChat,chat,group,
      bucketId:String(chatId),collection:source==='线下待生成图片'?'offlineGallery':'messages',
      channel:source==='线下待生成图片'||sourceChat.startsWith('offline_')?'offline':'online'});
  }
  for(const [chatId,rows] of Object.entries(store.offlineGallery||{}))if(Array.isArray(rows))for(const row of rows)
    if(row.status==='pending')add(row,row.faceLockEntityId,'线下待生成图片',chatId);
  for(const [chatId,rows] of Object.entries(store.messages||{}))if(Array.isArray(rows))for(const row of rows)
    if(row.isGenerating===true&&row.type==='image')add(row,row.faceLockEntityId||row.senderId,'聊天待生成图片',chatId);
  const albumHits=album?.claim(text)||[];
  const hasProfiles=Object.values(profiles).some(p=>p.enabled);
  const hasNative=(store.faceLockLibrary||[]).length>0;
  if(hits.some(h=>h.channel==='online')&&(hasProfiles||hasNative)||albumHits.length&&hasProfiles){
    if(hits.length+albumHits.length!==1)return {scoped:true,blocked:true,reason:'相同提示词对应多个待生成场景，无法确认本次参考'};
    return resolveScopedReference(store,hits[0]||albumHits[0],profiles);
  }
  if(!hits.length)return {reason:'未找到与本次提示词对应的待生成图片记录'};
  const pair=resolvePairedReference(store,hits,profiles);
  if(pair)return pair;
  // Even an unconfigured/unknown duplicate is a conflict. Do not take first/last.
  if(hits.some(h=>!h.id)||new Set(hits.map(h=>h.id)).size!==1)return {reason:'相同场景对应多个或未指定角色，无法唯一确认'};
  const hit=hits[0],person=entities.find(e=>String(e.id)===hit.id),profile=profiles[hit.id];
  const origin=hits.every(item=>item.channel===hit.channel&&item.source===hit.source)?{source:hit.source,channel:hit.channel}:{};
  const nativeLockOff=Boolean(person&&person.faceLock?.enabled!==true);
  const context={profile,person,...origin,scene:referenceSceneCast(hit.scene).scene,...referenceSceneData(hit),nativeLockOff};
  const sceneOnly=decision=>({...context,noIdentity:true,subjects:[],decision});
  if(!person||!profile?.enabled){
    if(nativeLockOff)return sceneOnly('本次按场景文字生成');
    return {...origin,reason:'该次图片对应角色尚未启用多图参考'};
  }
  const otherPeople=referenceForeignMentions(hit.scene.normalize('NFKC'),[person],entities.filter(e=>String(e.id)!==hit.id),profiles).length>0;
  // Native per-character prefixes can contain a name even for landscape shots.
  // Check the original scene, never the final composed prompt, for a person.
  const hasPerson=/\b(man|woman|male|female|person|portrait|selfie|boy|girl|1man|1woman|1boy|1girl)\b|男人|女人|男子|女子|人像|自拍|肖像/i.test(hit.scene)||referenceNames(person,profiles).some(name=>named(hit.scene,name));
  const excludesPerson=/\b(no people|no person|no humans|without people|empty scene|landscape only)\b|无人|没有人物|纯风景/i.test(hit.scene);
  if(!hasPerson||excludesPerson)return sceneOnly('本次为物品、风景或未确认人物的场景，不附人物参考');
  const availability=referenceAvailability(person,profile);
  if(availability==='disabled')return sceneOnly('原生锁脸已关闭，本次按场景文字生成');
  if(availability==='changed')return {...origin,reason:'该角色的原生锁脸绑定已改变，请重新保存参考设置'};
  return {...context,otherPeople};
}

// Counts declare how many subjects are in the scene, not which gender belongs to
// which identity. The identities still come from the verified conversation pair.
function referenceScenePeopleCount(scene){
  let typed=0,sawTyped=false;const totals=[];
  const words={one:1,two:2,three:3,four:4,five:5,six:6};
  const pattern=/(?:^|[\s,;，、])([0-9]+|one|two|three|four|five|six)\s*(boys?|girls?|men|women|man|woman|people|persons?|males?|females?)(?=$|[\s,;，、.:])/gi;
  for(const m of String(scene).matchAll(pattern)){
    const n=words[m[1].toLowerCase()]??Number(m[1]);
    if(/^(people|persons?)$/i.test(m[2]))totals.push(n);else{typed+=n;sawTyped=true;}
  }
  const distinct=[...new Set(totals)];
  if(distinct.length>1||distinct.length&&typed>distinct[0])return {conflict:true};
  return {count:distinct.length?distinct[0]:sawTyped?typed:null,conflict:false};
}

function resolvePairedReference(store,hits,profiles){
  if(hits.every(h=>h.channel==='online'))return null;
  const chats=hits.map(h=>(store.conversations||[]).find(c=>String(c.id)===h.chatId.replace(/^offline_/,'')));
  if(!chats.some(c=>referencePairForChat(store,c,profiles)))return null;
  const stop=reason=>({paired:true,blocked:true,reason});
  if(hits.some(h=>h.channel!=='offline'))return stop('线上和线下有相同的待生成场景，无法确认本次来源');
  if(chats.some(c=>!c)||new Set(chats.map(c=>String(c.id))).size!==1||new Set(hits.map(h=>h.scene)).size!==1)return stop('请求对应多个对话或场景，无法确认参考所属');
  const chat=chats[0],pair=referencePairForChat(store,chat,profiles);
  if(!pair)return stop('本次会话未找到可用的人设参考');
  const {character,base,automatic}=pair;
  if(chat.type==='group'||chat.isGroup)return stop('参考绑定目前仅支持一对一对话；剧情里可以有其他人物');
  if(!automatic&&!base?.enabled&&character.faceLock?.enabled===true)return stop('此对话的角色参考尚未启用');
  const user=(store.personas||[]).find(p=>String(p.id)===base.pairedPersonaId);
  if(hits.some(h=>h.id&&![String(character.id),String(base.pairedPersonaId)].includes(h.id)))return stop('原生记录指定了其他档案，无法确认参考所属');
  const parsed=referenceSceneCast(hits[0].scene),scene=parsed.scene;
  const names=p=>referenceNames(p,profiles);
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  let people=[],otherPeople=false,decision='';
  if(parsed.cast){
    if(parsed.cast.includes('char'))people.push(character);
    if(parsed.cast.includes('user')){if(!user)return stop('画面包含 user，但绑定的身份已不存在');people.push(user);}
    otherPeople=parsed.cast.includes('other');
    decision='本轮模型自动标记：'+parsed.cast.join(' + ');
  }else{
    let visible=scene.normalize('NFKC');
    const excluded=new Set();
    for(const person of [character,user].filter(Boolean))for(const name of names(person)){
      const n=escape(name);
      visible=visible.replace(new RegExp('(?:taken|shot|photographed) by '+n+'(?=$|[^a-z0-9])','gi'),' ')
        .replace(new RegExp(n+"(?:'s)? (?:POV|point of view|behind the camera)",'gi'),' ')
        .replace(new RegExp('(?:由|让)'+n+'(?:拍摄|拍照)','gi'),' ');
      visible=visible.replace(new RegExp('(?:without|except|not including) '+n+'(?=$|[^a-z0-9])|'+n+' (?:is not visible|is absent|off.screen)|(?:没有|不含|不包括)'+n,'gi'),()=>{excluded.add(String(person.id));return ' ';});
      visible=visible.replace(new RegExp(n+"['’]s (?:hoodie|shirt|jacket|room|bedroom|car|house|phone|camera)\\b",'gi'),' ');
    }
    const hasName=(p,extra)=>!excluded.has(String(p?.id))&&referenceNameMentions(visible,[...names(p),...extra]).length>0;
    let charVisible=hasName(character,['char','main character','主角色']),userVisible=hasName(user,['user','用户']);
    if(user&&names(character).some(n=>names(user).some(u=>u.toLowerCase()===n.toLowerCase()))&&charVisible&&userVisible)return stop('双方有相同的人物称呼，且本轮未提供画面标记，无法区分两组参考');
    const others=[...(store.contacts||[]),...(store.personas||[])].filter(p=>![String(character.id),String(base.pairedPersonaId)].includes(String(p.id)));
    const foreign=referenceForeignMentions(visible,[character,user].filter(Boolean),others,profiles,['char','main character','user','用户']);
    if(foreign.length){const chars=visible.split('');for(const m of foreign)for(let i=m.start;i<m.end;i++)chars[i]=' ';visible=chars.join('');charVisible=hasName(character,['char','main character','主角色']);userVisible=hasName(user,['user','用户']);}
    const counted=referenceScenePeopleCount(visible);
    const empty=/\b(no people|no person|no humans|without people|empty scene|landscape only)\b|无人|没有人物|纯风景/i.test(visible)||counted.count===0;
    if(!empty){
      if(charVisible)people.push(character);
      if(userVisible){if(!user)return stop('画面包含 user，但绑定的身份已不存在');people.push(user);}
      const human=counted.count>0||/\b(man|woman|men|women|male|female|person|people|portrait|selfie|boy|girl|soldier|soldiers|colleague|colleagues|couple|he|she|his|her|solo)\b|男人|女人|男子|女子|人像|自拍|士兵|同事|他|她|单人|两人|双人/i.test(visible);
      if(!people.length&&!foreign.length&&human&&!excluded.has(String(character.id))){
        const useUser=base.offlineUnnamedSolo==='user'&&(counted.count===1||/\b(solo|alone|single person)\b|单人|独照/i.test(visible));
        if(useUser){if(!user)return stop('默认单人人物为 user，但绑定身份已不存在');people=[user];}
        else people=[character];
        decision=useUser?'未标记，沿用已保存的 user 单人默认':'未标记，按本对话主角色辅助；未自动添加 user';
      }
    }
    otherPeople=foreign.length>0||counted.count>people.length&&counted.count>1||/\b(crowd|group photo|colleagues|soldiers)\b|多人|其他人|同事/i.test(visible);
    if(!decision)decision=empty?'无人场景，不附人物参考':people.length?'按本轮场景中的人物称呼':'仅其他人物或未确认主体，不附人物参考';
  }
  const subjects=[];
  if(people.some(p=>String(p.id)===String(base.pairedPersonaId))){
    const activePersona=chat.localSettings?.myActivePersonaId||chat.myActivePersonaId;
    if(!automatic&&activePersona&&String(activePersona)!==String(base.pairedPersonaId))return stop('当前对话使用的 user 身份与参考绑定不同，请重新选择');
  }
  for(const person of people){
    const profile=profiles[String(person.id)];
    if(person.faceLock?.enabled!==true&&(!profile?.enabled||profile.referenceMode!=='appearance'))continue;
    if(automatic&&!profile?.enabled)continue; // Auxiliary references never invent a missing profile.
    if(!profile?.enabled||!profile.identityImages?.length)return stop((person.name||person.handle)+' 尚未保存并启用人物参考图');
    if(referenceAvailability(person,profile)==='changed')return stop((person.name||person.handle)+' 的锁脸绑定已改变，请重新保存');
    subjects.push({person,profile,sceneRole:String(person.id)===String(character.id)?'char':'user'});
  }
  const kind=!subjects.length?'无人物参考':subjects.length===2?'双方分别参考':String(subjects[0].person.id)===String(base.pairedPersonaId)?'user 单人参考':'角色单人参考';
  return {paired:true,channel:'offline',profile:subjects[0]?.profile||base,person:subjects[0]?.person||character,subjects,anchorProfile:base,anchorPerson:character,scene,otherPeople,...referenceSceneData(hits[0]),
    nativeLockOff:character.faceLock?.enabled!==true,noIdentity:!subjects.length,decision,source:hits[0].source+' · '+kind+(otherPeople?' · 有其他出镜人物':'')+' · '+decision};
}

// Local summaries only: never persist image bytes, headers, API keys or request URLs.
function referenceHistorySnapshot(rows,now=Date.now()) {
  return rows.filter(r=>Number.isFinite(r.time)&&now-r.time<7*86400000).slice(0,12).map(r=>{
    const result={};
    for(const key of ['time','entity','mode','count','state','message','presetLabel','kind','source','photoStyle','composition','stage','sentCount','referenceCount','httpStatus','imageField'])
      if(typeof r[key]==='string')result[key]=r[key].slice(0,2000);else if(typeof r[key]==='number')result[key]=r[key];
    return result;
  });
}

// Scene descriptions in a new album exist only inside Roche until the batch
// finishes. Match the catalog response or the selected photo's generate action.
function createReferenceAlbum({store,enabled}){
  const pending=[];
  const prune=()=>{for(let i=pending.length-1;i>=0;i--)if(pending[i].until<=Date.now())pending.splice(i,1);};
  function remember(contactId,scenes,ttl){
    prune();
    for(const scene of scenes)if(typeof scene==='string'&&scene.trim().length>=4)
      pending.push({id:String(contactId),scene:scene.trim(),source:'角色相册生图',album:true,until:Date.now()+ttl});
    if(pending.length>80)pending.splice(0,pending.length-80);
  }
  function claim(prompt){
    prune();
    const hits=pending.filter(row=>referencePromptMatches(prompt,row.scene)||referencePromptMatches(prompt,referenceShot(row.scene).scene));
    const distinct=hits.filter((hit,i)=>hits.findIndex(row=>row.id===hit.id&&row.scene===hit.scene)===i);
    for(const hit of distinct)pending.splice(pending.indexOf(hit),1);
    return distinct;
  }
  const asText=v=>typeof v==='string'?v:Array.isArray(v)?v.map(x=>x?.text||'').join('\n'):'';
  async function inspect(input,init){
    if(!enabled())return null;
    const req=input instanceof Request?input:null;
    if(String(init?.method||req?.method||'GET').toUpperCase()!=='POST')return null;
    if(req&&init?.body===undefined&&!req.headers.get('content-type')?.includes('json'))return null;
    const raw=init?.body===undefined&&req?await req.clone().text():init?.body;
    if(typeof raw!=='string'||!raw.includes('私人相册数据')||raw.length>8*1024*1024)return null;
    const envelope=JSON.parse(raw);
    const wrapped=typeof envelope.url==='string'&&envelope.body!=null;
    if(wrapped&&envelope.bodyEncoding==='base64')return null; // Roche sends catalog JSON as text.
    const data=wrapped?(typeof envelope.body==='string'?JSON.parse(envelope.body):envelope.body):envelope;
    const message=data.messages?.find(m=>m.role==='system');
    const system=message?.content??data.system??data.systemInstruction?.parts;
    const text=asText(system);
    const name=text.match(/^你正在生成角色 "([^"\r\n]+)" 的私人相册数据。\n角色设定:/)?.[1];
    if(!name||!text.includes('[PHOTOS]')||!text.includes('Scene: <极其详细的英文画面视觉描述'))return null;
    const {contacts,conversations}=store();
    const owners=(contacts||[]).filter(c=>(c.name||(conversations||[]).find(chat=>chat.id===c.id)?.handle)===name);
    if(owners.length!==1)return null;
    const instruction='\n\n每张 Scene 请用姓名或称呼指明画面中确实看得见、能辨认的已知人物。相册主人、拍摄者或回忆里提到的人未出镜时，不要把其名字写成画面人物。风景和物品不加人物。未指定构图时，围绕每张照片的一次动作或反应取景，连续几张在环境、动作中景与局部细节间自然变化，避免重复摆拍。保留指定的镜头与原 Scene 格式。\n'+referenceShotInstruction;
    const append=v=>typeof v==='string'?v+instruction:[...v,{...(v[0]?.type?{type:'text'}:{}),text:instruction}];
    if(message)message.content=append(system);
    else if(data.system!==undefined)data.system=append(system);
    else data.systemInstruction.parts=append(system);
    if(wrapped)envelope.body=typeof envelope.body==='string'?JSON.stringify(data):data;
    const headers=new Headers(init?.headers||req?.headers);
    headers.delete('content-length');
    const next={...init,headers,body:JSON.stringify(envelope)};
    return {id:owners[0].id,input:req?new Request(req,next):input,init:req?undefined:next};
  }
  async function forward(catalog,fetchBase){
    const response=await fetchBase(catalog.input,catalog.init);
    if(response.ok)try{
      const result=await response.clone().json();
      const message=result.choices?.[0]?.message;
      const candidate=result.candidates?.[0]?.content;
      const holder=message?.content!=null?message:candidate?.parts!=null?candidate:result;
      const field=holder===candidate?'parts':'content';
      const content=holder[field];
      const raw=asText(content);
      const photos=raw.match(/\[PHOTOS\]([\s\S]*?)(?=\r?\n\[\/?[A-Z_]+\](?:\r?\n|$)|$)/i)?.[1];
      if(photos)remember(catalog.id,photos.split('---').slice(0,16).map(block=>{
        const scene=block.match(/^[^a-zA-Z0-9\r\n]*Scene\**\s*[:：][ \t]*([^\r\n]*(?:\r?\n(?![^a-zA-Z0-9\r\n]*(?:Scene|Text|Date)\**\s*[:：])[^\r\n]*)*)/im)?.[1];
        return scene?.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).join('\n').replace(/\*\*/g,'');
      }),45*60*1000);
      // Roche's catalog parser treats square brackets as section boundaries.
      if(photos&&/\[\[RR-SHOT:/i.test(raw)){
        const strip=text=>text.replace(referenceShotPattern,'').replace(/\[\[RR-SHOT:[^\r\n]*/gi,'');
        holder[field]=typeof content==='string'?strip(content):content.map(part=>typeof part?.text==='string'?{...part,text:strip(part.text)}:part);
        const headers=new Headers(response.headers);
        for(const key of ['content-length','content-encoding','etag'])headers.delete(key);
        return new Response(JSON.stringify(result),{status:response.status,statusText:response.statusText,headers});
      }
    }catch{}
    return response;
  }
  return {claim,inspect,forward,remember};
}

async function createRocheReferenceBoard(references){
  const tiles=references.filter(ref=>ref.role!=='style');
  const people=[...new Set(tiles.map(tile=>tile.subjectId))];
  if(people.length!==2)throw Error('参考板需要两位已确认的出镜人物。');
  const canvas=document.createElement('canvas');
  canvas.width=1536;
  canvas.height=Math.max(1260,...people.map(id=>tiles.filter(t=>t.subjectId===id).length*500+136));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('当前浏览器无法绘制参考板。');
  const pad=28,columnWidth=(canvas.width-3*pad)/2;
  ctx.fillStyle='#f3f4f6';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#1c2330';
  ctx.font='600 30px system-ui, sans-serif';
  ctx.fillText('Reference photos • two people',pad,48);
  for(const [column,id] of people.entries()){
    const owned=tiles.map((tile,index)=>({tile,number:index+1})).filter(({tile})=>tile.subjectId===id);
    const x=pad+column*(columnWidth+pad);
    const tileHeight=(canvas.height-136-(owned.length-1)*pad)/owned.length;
    ctx.font='600 26px system-ui, sans-serif';
    ctx.fillText('P'+(column+1)+' · '+String(owned[0].tile.subjectName||'').slice(0,64),x,91,columnWidth);
    for(const [index,{tile,number}] of owned.entries()){
      const y=110+index*(tileHeight+pad);
      const image=new Image();
      await new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=()=>reject(Error('参考板中的一张图片无法读取。'));
        image.src=tile.image;
      });
      ctx.fillStyle='#fff';
      ctx.fillRect(x,y,columnWidth,tileHeight);
      ctx.fillStyle='#1c2330';
      ctx.font='500 21px system-ui, sans-serif';
      ctx.fillText(`P${column+1} / Tile ${number} · ${tile.part||(tile.role==='appearance'?'appearance':'face')}`,x+14,y+30,columnWidth-28);
      const scale=Math.min((columnWidth-28)/image.naturalWidth,(tileHeight-58)/image.naturalHeight);
      const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
      ctx.drawImage(image,x+(columnWidth-width)/2,y+44+(tileHeight-58-height)/2,width,height);
    }
  }
  return {image:canvas.toDataURL('image/jpeg',.9),role:'board'};
}

function createReferenceDelivery({store,report}){
  const waiting=new Map();
  let timer;

  function check(){
    for(const [key,{record,job,until}] of waiting){
      const rows=store()?.[job.store]?.[job.chatId];
      const row=Array.isArray(rows)?rows.find(row=>String(row.id)===job.id):null;
      const album=job.store==='offlineGallery';
      const ready=album?row?.status==='done'&&row.base64:
        row?.type==='image'&&row.isGenerating!==true&&typeof row.content==='string'&&row.content&&row.content!=='PENDING';
      const failed=album?row?.status==='failed':row?.type==='spoiler'&&row.isGenerating!==true;
      if(ready)finish(record,'received',' Roche 已接收图片。');
      else if(failed)finish(record,'display',' Roche 未能读取或显示这张图片。');
      else if(Date.now()>=until)finish(record,'display-unconfirmed',' 尚未在 Roche 中确认显示。');
      else continue;
      waiting.delete(key);
    }
    if(!waiting.size){clearInterval(timer);timer=undefined;}
  }

  function finish(record,stage,message){
    record.stage=stage;
    if(stage==='display')record.state='failed';
    record.message+=message;
    report(record);
  }

  return {
    track(record,job){
      if(!job?.id||!job.chatId||!['messages','offlineGallery'].includes(job.store))return false;
      const key=JSON.stringify([job.store,job.chatId,job.id]);
      const previous=waiting.get(key);
      if(previous&&previous.record!==record)finish(previous.record,'display-unconfirmed',' 同一位置发起了另一次生成，本次显示状态未确认。');
      waiting.set(key,{record,job,until:Date.now()+60000});
      if(!timer)timer=setInterval(check,800);
      return true;
    },
    dispose(){clearInterval(timer);timer=undefined;waiting.clear();}
  };
}

/* Embedded enhancement for the account-login Roche builds checked on 2026-10-18. */
(() => {
  'use strict';
  if (!window.RochePlugin?.register) throw Error('请在 Roche 插件管理中安装。');
  window.__rocheReferencePlugin?.dispose();
  const ID='roche-reference-plus', VERSION='0.9.2';
  let disposed=false, db, runtime, loading, ui, engine, presets, hook, observer, frame=0, api, field='image', resultMode='native', noticeTimer;
  const presetRows=new Map();
  const records=new Map(), inserted=new Set(), mounts=new Map();
  const hasProfiles=()=>[...records.values()].some(p=>p.enabled);
  const album=createReferenceAlbum({store:()=>runtime.store,enabled:hasProfiles});
  const coordinator=rocheFetchCoordinator();
  let previousFetch,protection=true,photoStyle='original',boardMode=false;
  const delivery=createReferenceDelivery({store:()=>runtime?.store,report:record=>engine?.report(record)});
  async function savePhotoStyle(value){
    const selected=referencePhotoStyle(value);
    await storage('put','photoStyle',selected);
    photoStyle=selected;
  }
  const startupRecords=[];
  let hostState,lifecycleTimer,seenInstalled=false,historyRows=[],historyWrite=Promise.resolve();
  function checkLifecycle(){
    if(!hostState||disposed)return;
    const entry=hostState.installed.find(p=>p.id===ID||p.registeredId===ID);
    if(entry)seenInstalled=true;
    if(seenInstalled&&(!entry||entry.enabled===false))dispose();
  }
  // Register synchronously, before discovery/import/IndexedDB can yield to another plugin.
  const releaseFetch=coordinator.register(ID,next=>{
    previousFetch=next;
    return async function(input,init){
      checkLifecycle();
      if(disposed)return next.call(this,input,init);
      if(!hook&&await referenceImageRequest(input,init)){
        const signal=init?.signal||(input instanceof Request?input.signal:null);
        let timer,onAbort;
        try{
          await Promise.race([initialize(),new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('startup timeout')),8000);
            onAbort=()=>reject(new DOMException('Aborted','AbortError'));
            if(signal?.aborted)onAbort();else signal?.addEventListener('abort',onAbort,{once:true});
          })]);
          if(signal?.aborted)throw new DOMException('Aborted','AbortError');
          if(disposed)return next.call(this,input,init);
          if(!hook)throw Error('not ready');
        }catch(error){
          if(signal?.aborted)throw error;
          const message='参考插件尚未就绪，本次未提交生图接口。请先打开多图参考确认连接状态，再手动重试。';
          const row={time:Date.now(),entity:'参考保护',mode:'启动检查',count:0,state:'blocked',message};
          if(engine)engine.report(row);else{startupRecords.push(row);if(startupRecords.length>20)startupRecords.shift();}
          toast(message);
          return new Response(JSON.stringify({error:{message}}),{status:403,headers:{'Content-Type':'application/json','x-roche-reference-error':'true'}});
        }finally{clearTimeout(timer);if(onAbort)signal?.removeEventListener('abort',onAbort);}
      }
      return hook?hook.fetch(input,init):next.call(this,input,init);
    };
  });
  function toast(message){
    if(api?.ui?.toast)api.ui.toast(message);
    else if(runtime?.store?.capsuleToast){Object.assign(runtime.store.capsuleToast,{show:true,message:String(message),icon:'image',iconColor:'text-amber-400'});clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{runtime.store.capsuleToast.show=false;},8000);}
  }
  function storage(action,key,value){return new Promise((resolve,reject)=>{
    const tx=db.transaction('settings',action==='getAll'?'readonly':'readwrite'), store=tx.objectStore('settings');
    const req=action==='getAll'?store.getAll():store.put({id:key,value});
    let result;req.onsuccess=()=>{result=req.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(Error('浏览器储存失败'));tx.onabort=()=>reject(Error('浏览器储存操作中止'));
  });}
  async function openDatabase(){
    db=await new Promise((resolve,reject)=>{const req=indexedDB.open('roche-reference-plus-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('settings',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('无法打开参考图储存'));});
    for(const row of await storage('getAll')){if(row.id==='history'&&Array.isArray(row.value))historyRows=referenceHistorySnapshot(row.value);else if(row.id==='protection')protection=row.value!==false;else if(row.id==='resultMode')resultMode=row.value==='embedded'?'embedded':'native';else if(row.id==='photoStyle')photoStyle=referencePhotoStyle(row.value);else if(row.id==='boardMode')boardMode=row.value===true;else if(row.id==='field')field=row.value==='image[]'?'image[]':'image';else if(row.id.startsWith('profile:'))records.set(row.id.slice(8),row.value);else if(row.id.startsWith('presets:'))presetRows.set(row.id.slice(8),row.value);}
  }
  const entities=()=>runtime?[...runtime.store.contacts.map(e=>({...e,_rrKind:'contact'})),...runtime.store.personas.map(e=>({...e,_rrKind:'persona'}))]:[];
  const blob=data=>{const [head,value]=data.split(',');return new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))],{type:head.slice(5).split(';')[0]});};
  async function save(entity,profile){
    if(profile.enabled&&!profile.identityImages.length)throw Error('请至少添加 1 张人物参考图。');
    if(profile.pairedPersonaId&&(entity._rrKind!=='contact'||!runtime.store.personas.some(p=>String(p.id)===profile.pairedPersonaId)))throw Error('请选择此角色对话中存在的 user 身份。');
    const old=records.get(String(entity.id)), current=entities().find(e=>e.id===entity.id);
    if(!current)throw Error('找不到这个角色，请刷新设置。');
    const previousLock=old?.libraryId && old.libraryId===current.faceLock?.libraryItemId ? old.previousLock : JSON.parse(JSON.stringify(current.faceLock||{enabled:false,libraryItemId:''}));
    let next={...profile,id:String(entity.id),updatedAt:Date.now(),previousLock};
    let bound=false;
    try{
      if(profile.enabled&&(profile.referenceMode!=='appearance'||current.faceLock?.enabled===true)){
        const anchor=profile.identityImages[profile.primaryIndices[0] ?? 0];
        const boundDigest=await hook.digest(blob(anchor));
        const item=await runtime.addFaceLockLibraryItem({image:anchor,fingerprint:`${ID}:${entity.id}:${boundDigest}`,sourceSenderId:entity.id,sourceSenderName:entity.handle||entity.name,prompt:'多图参考插件 · 主图'});
        next={...next,libraryId:item.id,boundDigest};
        await runtime.setEntityFaceLock(entity.id,{enabled:true,libraryItemId:item.id,weight:current.faceLock?.weight||.7});bound=true;
      }else if(!profile.enabled&&current.faceLock?.enabled===true&&old?.libraryId&&old.libraryId===current.faceLock.libraryItemId){
        await runtime.setEntityFaceLock(entity.id,old.previousLock||{enabled:false,libraryItemId:''});bound=true;
      }
      await storage('put','profile:'+entity.id,next);records.set(String(entity.id),next);
    }catch(error){
      if(bound)try{await runtime.setEntityFaceLock(entity.id,current.faceLock||{enabled:false,libraryItemId:''});}catch{throw Error('保存失败且旧锁脸选择未能恢复，请在原锁脸管理里重新确认选择。');}
      throw Error('保存未完成，请检查浏览器储存空间后重试。');
    }
  }
  function bindingStatus(id){
    const profile=records.get(String(id));
    if(!profile?.enabled)return '';
    const person=entities().find(entity=>String(entity.id)===String(id));
    switch(referenceAvailability(person,profile)){
      case 'appearance':return '原生锁脸已关闭，支持参考图的接口仍可使用这些外貌参考。';
      case 'disabled':return '原生锁脸已关闭，本人物按场景描述生成。';
      case 'bound':return '人物参考已绑定，实际提交内容可在生成记录中查看。';
      default:return '人物参考绑定已改变，请重新保存参考设置。';
    }
  }
  async function initialize(){
    if(loading)return loading;
    loading=(async()=>{
      const urls=await discoverRocheCores({entries:performance.getEntriesByType('resource'),document,href:location.href,fetch:previousFetch});
      if(disposed)return;
      if(!urls.length)throw Error('尚未找到已加载的 Roche 角色程序。请先进入联系人页面后重试；现有参考图仍保留，无需清理网站数据。');
      for(const url of urls){
        try{const module=await import(url);if(disposed)return;
          const candidate=Object.values(module).find(v=>v?.store&&typeof v.setEntityFaceLock==='function'&&typeof v.addFaceLockLibraryItem==='function');
          if(candidate&&Array.isArray(candidate.store.contacts)&&Array.isArray(candidate.store.personas)&&Array.isArray(candidate.store.faceLockLibrary)){
            runtime=candidate;
            hostState=Object.values(module).find(v=>v&&Array.isArray(v.installed)&&Array.isArray(v.apps)&&typeof v.ready==='boolean');
            if(hostState){checkLifecycle();if(disposed)return;lifecycleTimer=setInterval(checkLifecycle,1000);}
            break;
          }
        }catch{}
      }
      if(!runtime)throw Error('当前 Roche 的角色接口发生变化，暂未连接多图增强。现有参考图仍保留，请等待适配。');
      await openDatabase();if(disposed){db?.close();return;}
      engine=createRocheReferenceEngine({entities:()=>entities().map(e=>({...e,...(records.has(String(e.id))?{rocheImageReferencesV1:records.get(String(e.id))}:{})})),save,identityAllowed:()=>true,notify:toast,
        initialHistory:historyRows.map(r=>r.state==='running'?{...r,state:'unknown',stage:'interrupted',message:r.message+' 页面曾关闭或刷新，最终结果未确认，请查看站点记录。'}:
          r.stage==='returned'?{...r,stage:'display-unconfirmed',message:r.message+' 页面曾关闭或刷新，显示状态未确认。'}:r),
        persistHistory:rows=>{if(disposed)return;const snapshot=referenceHistorySnapshot(rows);historyWrite=historyWrite.then(()=>storage('put','history',snapshot)).catch(()=>{});},
        exportPresetLibraries:()=>presets.exportLibraries(),preparePresetImport:groups=>presets.prepareImport(groups,new Set(entities().map(e=>String(e.id)))),importPresetLibraries:groups=>presets.importPrepared(groups)});
      presets=createRocheReferencePresets({cleanProfile:engine.cleanProfile,initial:[...presetRows],persist:(id,items)=>storage('put','presets:'+id,items)});
      hook=createReferenceNetwork({album,photoStyle:()=>photoStyle,boardMode:()=>boardMode,makeBoard:createRocheReferenceBoard,observeDelivery:delivery.track,
        annotateGroup:(input,init)=>hasProfiles()?referenceAnnotateOfflineRequest(input,init,true):null,protect:()=>protection,
        resolveContext:prompt=>resolveReferenceContext(runtime.store,prompt,Object.fromEntries(records),album),
        profiles:()=>Object.fromEntries(records),native:()=>({entities,identityImage:id=>runtime.store.faceLockLibrary.find(item=>item.id===id)?.image}),engine,
        offlineCheck:createOfflineImageCheck({report:row=>engine.report(row),prepareRequest:(input,init)=>hasProfiles()?referenceAnnotateOfflineRequest(input,init):null}),
        presetLabel:profile=>{const snapshot=JSON.stringify(engine.cleanProfile(profile));const matches=presets.list(profile.id).filter(item=>JSON.stringify(item.profile)===snapshot);return matches.length?matches.map(item=>item.name).join(' / '):'自定义参考设置';},
        field:()=>field,toast,fetchBase:createReferenceResultTransport({fetchBase:previousFetch,mode:()=>resultMode,notify:toast})});
      for(const row of startupRecords.splice(0))engine.report(row);
      ui=createRocheReferenceUI(engine,{pluginMode:true,photoStyles:REFERENCE_PHOTO_STYLES,photoStyle:()=>photoStyle,savePhotoStyle,
        boardMode:()=>boardMode,saveBoardMode:async value=>{await storage('put','boardMode',value);boardMode=value;},
        protection:()=>protection,saveProtection:async value=>{await storage('put','protection',value);protection=value;},
        connectionStatus:()=>coordinator.status().entryUnchanged?'插件已连接本页请求入口；仍以每次生成记录为准。':'页面请求入口已变化，是否兼容尚未确认。请刷新 Roche 后重新打开本面板。',
        presets,bindingStatus,legacyImage:id=>{const p=entities().find(e=>String(e.id)===String(id));return runtime.store.faceLockLibrary.find(x=>x.id===p?.faceLock?.libraryItemId)?.image||'';},
        resultMode:()=>resultMode,saveResultMode:async value=>{await storage('put','resultMode',value);resultMode=value;},saveField:async value=>{await storage('put','field',value);field=value;}});
      scan();
    })().catch(error=>{loading=null;throw error;});return loading;
  }
  async function open(id){try{await initialize();if(disposed)return;ui.open({oaiReferenceImageField:field},id);}catch(e){api?.ui?.toast?.(e.message);if(!api)alert(e.message);}}
  function instanceAt(element){
    const roots=new Set();
    for(let n=element;n;n=n.parentElement){if(n.__vueParentComponent)return n.__vueParentComponent;if(n._vnode)roots.add(n._vnode);}
    const app=document.querySelector('#app');if(app?._vnode)roots.add(app._vnode);
    let found=null,depth=-1;const seen=new Set();
    function visit(v,owner,level){
      if(!v||typeof v!=='object'||seen.has(v)||seen.size>20000)return;seen.add(v);
      const current=v.component||owner;
      if(v.el&&(v.el===element||v.el.nodeType===1&&v.el.contains(element))&&current&&level>=depth){found=current;depth=level;}
      if(v.component?.subTree)visit(v.component.subTree,current,level+1);
      if(Array.isArray(v.children))for(const child of v.children)visit(child,current,level+1);
      if(v.suspense?.activeBranch)visit(v.suspense.activeBranch,current,level+1);
    }
    for(const root of roots)visit(root,null,0);return found;
  }
  function entityAt(element){
    for(let vm=instanceAt(element);vm;vm=vm.parent){
      const p=vm.props||{},name=vm.type?.__name||vm.type?.name;
      if(name==='FaceLockSettingsModal'&&p.entityId)return String(p.entityId);
      if(name==='ContactEdit'&&p.contactId)return String(p.contactId);
      if(p.personaId&&runtime?.store.personas.some(e=>String(e.id)===String(p.personaId)))return String(p.personaId);
      if((name==='ChatSettings'||name==='ChatSettingsIdentity')&&p.chatId&&runtime){
        const c=runtime.store.conversations?.find(c=>String(c.id)===String(p.chatId));
        const id=c?.contactId||c?.participants?.find(x=>runtime.store.contacts.some(e=>e.id===x));if(id)return String(id);
      }
    }return null;
  }
  function noteAlbumGenerate(event){
    // A customized toolbar can forward a click to Roche's own photo control.
    if(!runtime||!(event.target instanceof Element))return;
    const target=event.target.closest('button, .cursor-pointer');
    if(!target||target.disabled||![...target.querySelectorAll('.material-symbols-outlined')]
      .some(icon=>['refresh','magic_button'].includes(icon.textContent.trim())))return;
    for(let vm=instanceAt(target);vm;vm=vm.parent){
      if((vm.type?.__name||vm.type?.name)!=='GalleryDetail')continue;
      const {contactId,photo}=vm.props?.params||{};
      if(photo?.id&&runtime.store.contacts.some(p=>p.id===contactId))album.remember(contactId,[photo.sceneDescription],2*60*1000);
      break;
    }
  }
  function scan(){
    if(disposed)return;for(const button of inserted)if(!button.isConnected)inserted.delete(button);
    for(const label of document.querySelectorAll('h3,p,span,div')){
      if(label.children.length||label.closest('.rr-overlay,[data-rr-plus]'))continue;
      if(!['锁脸','绘图配置','人设描述'].includes(label.textContent.trim()))continue;
      const id=entityAt(label);if(!id)continue;
      const container=label.parentElement;if(!container||container.querySelector(':scope > [data-rr-plus]'))continue;
      const button=document.createElement('button');button.type='button';button.textContent='多图参考';button.dataset.rrPlus='entry';
      button.style.cssText='font:600 13px -apple-system,sans-serif;color:#171719;background:#fff;border:1px solid #e6e6e8;border-radius:999px;padding:9px 15px;margin:8px 0;cursor:pointer;white-space:nowrap;';
      button.onclick=event=>{event.preventDefault();event.stopPropagation();const currentId=entityAt(label);if(currentId)open(currentId);};
      container.append(button);inserted.add(button);
    }
  }
  function mount(container,hostApi){
    api=hostApi;const box=document.createElement('div');box.dataset.rrPlus='settings';box.style.cssText='padding:24px;font:15px/1.7 -apple-system,sans-serif;color:#171719;background:#fff;min-height:100%;box-sizing:border-box;';
    const title=document.createElement('h2');title.textContent='锁脸多图参考 · '+VERSION;
    const help=document.createElement('p');help.textContent='角色从「锁脸」进入，我的参考从「人设库 → 编辑人设 → 人设描述」进入。每人最多 4 张人物图。';
    const button=document.createElement('button');button.textContent='管理人物与画风参考';button.onclick=()=>open();
    const note=document.createElement('p');note.textContent='私聊和群聊按出镜人物匹配参考，线下读取当前聊天人设。实际提交的人物和参考图可在「生成记录」核对。支持当前页面的 OAI 生图。';
    const status=document.createElement('p');status.textContent='正在检查兼容性……';
    box.append(title,help,button,note,status);container.append(box);mounts.set(container,()=>box.remove());
    initialize().then(()=>{if(!disposed)status.textContent='已连接当前账号版 Roche，参考图增强已就绪。';}).catch(e=>status.textContent=e.message);
  }
  function dispose(){if(disposed)return;disposed=true;document.removeEventListener('click',noteAlbumGenerate,true);clearInterval(lifecycleTimer);hook?.dispose();delivery.dispose();releaseFetch();ui?.dispose();observer?.disconnect();cancelAnimationFrame(frame);clearTimeout(noticeTimer);for(const b of inserted)b.remove();for(const clean of mounts.values())clean();historyWrite.finally(()=>db?.close());}
  window.RochePlugin.register({
    id:ID,name:'锁脸多图参考',version:VERSION,
    chat:{scope:{conversationTypes:['direct','group']},async contextProvider(context){
      if(disposed)return '';
      await initialize();
      return disposed||!runtime?'':onlineReferenceHint(runtime.store,context,Object.fromEntries(records));
    }},
    apps:[{id:ID+'-settings',name:'锁脸多图参考',icon:'photo_library',mount,unmount:c=>{mounts.get(c)?.();mounts.delete(c);}}],
  });
  window.__rocheReferencePlugin={dispose,open};
  document.addEventListener('click',noteAlbumGenerate,true);
  observer=new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;scan();});});observer.observe(document.body,{childList:true,subtree:true});scan();
  initialize().catch(()=>{});
})();

})();
