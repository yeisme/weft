const STATES={default:T("平常","As usual"),loading:T("加载中","Loading"),empty:T("空的","Empty"),error:T("出错","Error")};
const WIDTHS={mobile:[390,760],tablet:[820,900],deck:[1280,720],desktop:[1280,800]};
let at=0,state="default",pointing=false,pointed=null;const changed={};
const screen=()=>DATA.screens[at];
const frame=el("iframe",{sandbox:"allow-scripts",title:T("原型画面","The screen")}),stage=el("div",{class:"stage"},frame),bars=el("div"),knobs=el("section"),foot=el("div",{class:"foot"});
const say=message=>frame.contentWindow&&frame.contentWindow.postMessage(Object.assign({nonce:screen().nonce},message),"*");
const context=more=>tell("ui/update-model-context",Object.assign({prototype_id:DATA.id,screen:screen().title,screen_id:screen().id,state,revision:DATA.revision},more));
function size(){
  const [width,height]=WIDTHS[screen().device]||WIDTHS.desktop,scale=Math.min(1,stage.clientWidth/width);
  Object.assign(frame.style,{width:width+"px",height:height+"px",transform:`scale(${scale})`,left:Math.max(0,(stage.clientWidth-width*scale)/2)+"px"});
  stage.style.height=height*scale+"px";
}
function open(next){at=next;state="default";pointed=null;frame.srcdoc=screen().html;size();draw();context();}
function draw(){
  bars.replaceChildren(DATA.screens.length>1?tabs(T("界面","Screens"),DATA.screens.map((one,index)=>[index,one.title]),at,open):"",
    tabs(T("状态","States"),(screen().states||["default"]).filter(name=>STATES[name]).map(name=>[name,STATES[name]]),state,name=>{state=name;say({type:"weft:host:set-state",state:name});draw();context();}));
  foot.replaceChildren(el("button",{type:"button",class:"word","aria-pressed":String(pointing),onclick:()=>{pointing=!pointing;say({type:"weft:host:inspect",enabled:pointing});draw();}},pointing?T("点一下画面里的一处","Press a part of the screen"):T("指一处给它看","Point at something")),
    el("span",{class:"quiet"},pointed?T("指着：","Pointing at: ")+pointed:""),
    Object.keys(changed).length?go(T("保存这些调整","Keep these settings"),()=>tell("ui/request-action",{approval:{schema:"yeisme.approval.v1",target_app:"weft",action:"prototype.apply_tweaks",risk_level:"R2",confirm_mode:"host_confirmed",base_revision:DATA.revision,summary:`Keep ${Object.keys(changed).length} settings of the prototype “${DATA.title}”`,arguments:{prototype_id:DATA.id,tweaks:changed}}})):"");
}
function knob(field){
  const value=DATA.values[field.key]??field.default??"",label=field.label||field.key,name={"aria-label":label};
  const written=to=>field.unit&&typeof to==="number"?to+field.unit:to;
  const set=to=>{changed[field.key]=to;say({type:"weft:host:set-tweak",key:field.key,value:written(to),cssVar:field.css_var});context({tweaks:changed});draw();};
  let control;
  if(field.kind==="color")control=el("input",{...name,type:"color",value:/^#[0-9a-f]{6}$/i.test(value)?value:"#1c1b19",oninput:event=>set(event.target.value)});
  else if(field.kind==="range")control=el("input",{...name,type:"range",min:field.min??0,max:field.max??100,step:field.step??1,value:parseFloat(value)||0,oninput:event=>set(Number(event.target.value))});
  else if(field.kind==="toggle")control=el("input",{...name,type:"checkbox",checked:value===true||value==="true",onchange:event=>set(event.target.checked)});
  else if(field.kind==="select"&&(field.options||[]).length)control=el("select",{...name,onchange:event=>set(event.target.value)},field.options.map(option=>el("option",{value:option,selected:option===String(value)},option)));
  else control=el("input",{...name,class:"typed",type:"text",value:String(value),oninput:event=>set(event.target.value)});
  return el("label",{class:"set"},el("span",null,label),control);
}
window.addEventListener("message",event=>{
  const data=event.data;
  if(event.source!==frame.contentWindow||!data||data.nonce!==screen().nonce)return;
  if(data.type==="weft:proto:ready"&&state!=="default")say({type:"weft:host:set-state",state});
  else if(data.type==="weft:proto:navigate"){const to=DATA.screens.findIndex(one=>one.slug===data.targetSlug);if(to>=0)open(to);}
  else if(data.type==="weft:proto:pin"&&typeof data.selector==="string"){pointed=String(data.label||data.selector).slice(0,80);pointing=false;say({type:"weft:host:inspect",enabled:false});draw();context({pinned_selector:data.selector.slice(0,300),pinned_label:pointed});}
});
if(DATA.screens.length){
  const knobsOf=(screen().tweaks||[]).map(knob);
  if(knobsOf.length)knobs.append(el("h2",null,T("可以调的","Settings")),...knobsOf);
  show(head(DATA.title),bars,stage,knobsOf.length>0&&knobs,foot);
  new ResizeObserver(size).observe(stage);open(0);
}else show(head(DATA.title||T("原型","Prototype")),none(DATA.id?T("这个原型还没有画面。","This prototype has no screens yet."):T("还没有原型。在 Weft 里做一个，这里就能打开。","There is no prototype yet. Make one in Weft and it opens here.")));
