// The four small apps speak the language of the program they are shown in. Names come from a library, and so from anywhere:
// they are only ever set as text, never as markup.
const zh=/^zh/i.test(navigator.language||""),T=(han,latin)=>zh?han:latin;
document.documentElement.lang=zh?"zh-CN":"en";
const el=(tag,props,...kids)=>{
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props||{})){
    if(value==null||value===false)continue;
    if(key.startsWith("on"))node.addEventListener(key.slice(2),value);
    else if(key==="style")for(const [name,to] of Object.entries(value))node.style.setProperty(name,to);
    else node.setAttribute(key,value===true?"":value);
  }
  node.append(...kids.flat().filter(kid=>kid!=null&&kid!==false&&kid!==""));
  return node;
};
const app=document.getElementById("app");
const show=(...parts)=>app.replaceChildren(...parts.filter(Boolean));
const tell=(method,params)=>window.weftBridge.send(method,params);
const tabs=(label,options,value,choose)=>el("div",{class:"tabs",role:"group","aria-label":label},options.map(([key,name])=>
  el("button",{type:"button","aria-pressed":String(key===value),onclick:()=>choose(key)},name)));
const head=(title,...rest)=>el("header",null,el("h1",null,title),...rest);
const none=words=>el("p",{class:"none"},words);
const go=(words,press,off)=>el("button",{type:"button",class:"go",disabled:off,onclick:press},words);
const kind=item=>T(...(KINDS[item.media]||KINDS.document));
const picture=item=>item.picture?el("img",{src:item.picture,alt:"",draggable:"false"}):el("span",{class:"face"},el("small",null,kind(item)),item.title);
const bytes=n=>n>=1048576?(n/1048576).toFixed(1)+" MB":n>=1024?Math.round(n/1024)+" KB":n+" B";
const KINDS={image:["图片","Picture"],video:["视频","Video"],audio:["音频","Audio"],interactive:["网页","Web page"],document:["文档","Document"]};
