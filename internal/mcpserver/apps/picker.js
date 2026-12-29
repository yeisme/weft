const chosen=new Set();let tag="",query="";
const about=()=>DATA.items.filter(item=>chosen.has(item.id)).map(item=>`“${item.title}” (${item.id})`).join(", ");
const tags=[...new Set(DATA.items.flatMap(item=>item.tags||[]))].slice(0,10);
const field=el("input",{type:"search",class:"search",placeholder:T("按名字或标签找","Find by name or tag"),"aria-label":T("找素材","Find assets"),oninput:event=>{query=event.target.value.toLowerCase();wall();}});
const place=el("div",{class:"wall"}),kinds=el("div"),foot=el("div",{class:"foot"});
function wall(){
  const found=DATA.items.filter(item=>(!tag||(item.tags||[]).includes(tag))&&(!query||[item.title,...(item.tags||[])].some(word=>word.toLowerCase().includes(query))));
  place.replaceChildren(...(found.length?found.map(item=>el("button",{type:"button","aria-pressed":String(chosen.has(item.id)),"aria-label":item.title,style:{"--r":String(item.ratio||1.4)},onclick:()=>{
    if(!chosen.delete(item.id))chosen.add(item.id);
    tell("ui/update-model-context",{asset_ids:[...chosen],count:chosen.size});wall();
  }},picture(item),el("span",{class:"tick"}),item.picture&&el("small",null,item.title))):[none(T("没有找到。换个词试试。","Nothing found. Try another word."))]));
  kinds.replaceChildren(tags.length?tabs(T("标签","Tags"),[["",T("全部","All")],...tags.map(name=>[name,"#"+name])],tag,key=>{tag=key;wall();}):"");
  foot.replaceChildren(el("span",{class:"quiet"},chosen.size?T(`选了 ${chosen.size} 份`,`${chosen.size} chosen`):T("点一下就选上","Press to choose")),
    go(T("就用这些","Use these"),()=>tell("ui/message",{role:"user",text:`Use these assets from my Weft library: ${about()}.`}),!chosen.size));
}
if(DATA.items.length){show(head(T("从素材库里挑","From the library")),field,kinds,place,foot);wall();}
else show(head(T("从素材库里挑","From the library")),none(T("库里还没有可以给别的工具用的素材。私密的不会出现在这里。","There is nothing in the library that other tools may use yet. Private things never appear here.")));
