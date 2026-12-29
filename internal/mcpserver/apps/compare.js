let best="",differing=false;
const text=value=>value==null||value===""?"—":String(value);
const ROWS=[
  [T("类型","Kind"),kind],
  [T("尺寸","Dimensions"),item=>item.width&&item.height?`${item.width} × ${item.height}`:""],
  [T("大小","Size"),item=>item.size?bytes(item.size):""],
  [T("评分","Rating"),item=>item.rating?"★".repeat(item.rating):""],
  [T("标签","Tags"),item=>(item.tags||[]).map(tag=>"#"+tag).join("  ")],
  [T("颜色","Colours"),item=>(item.colors||[]).join(" "),item=>el("span",{class:"dots"},(item.colors||[]).map(colour=>el("i",{title:colour,style:{background:colour}})))],
];
function draw(){
  const items=DATA.items,rows=ROWS.map(([name,value,node])=>({name,node,values:items.map(value)})).map(row=>({...row,same:row.values.every(value=>value===row.values[0])}));
  show(head(T("对比","Compare")),
    el("div",{class:"side"},items.map(item=>el("button",{type:"button","aria-pressed":String(item.id===best),onclick:()=>{best=item.id;tell("ui/update-model-context",{selected_asset_id:best});draw();}},picture(item),el("span",{class:"tick"}),el("b",null,item.title)))),
    el("section",null,
      el("div",{class:"bar"},el("span"),el("button",{type:"button",class:"word","aria-pressed":String(differing),onclick:()=>{differing=!differing;draw();}},T("只看不一样的","Only what differs"))),
      el("table",null,el("thead",null,el("tr",null,el("th"),items.map(item=>el("th",{scope:"col"},item.title)))),
        el("tbody",null,rows.filter(row=>!differing||!row.same).map(row=>el("tr",{"data-same":row.same},el("th",{scope:"row"},row.name),items.map((item,at)=>el("td",null,row.node&&row.values[at]?row.node(item):text(row.values[at]))))))),
    ),
    el("div",{class:"foot"},el("span",{class:"quiet"},best?T("选了：","Chosen: ")+items.find(item=>item.id===best).title:T("点一张，就是它了","Press the one you want")),
      go(T("就用这一张","Use this one"),()=>{const item=items.find(one=>one.id===best);tell("ui/message",{role:"user",text:`I choose “${item.title}” (${item.id}) from this comparison. Go on with it.`});},!best)));
}
if(DATA.items.length>1)draw();
else show(head(T("对比","Compare")),none(T("对比要有两份以上的素材。先挑几份，再打开这里。","A comparison needs two assets or more. Choose some first and open this again.")));
