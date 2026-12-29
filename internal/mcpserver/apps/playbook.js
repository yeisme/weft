const LETTERS=T("一页好版面 Aa 123","A page well set Aa 123");
const names={display_font:T("标题","Headings"),display:T("标题","Headings"),body_font:T("正文","Text"),body:T("正文","Text"),mono_font:T("代码","Code"),mono:T("代码","Code")};
const colours=Object.entries(DATA.colors||{}),type=Object.keys(names).filter(name=>(DATA.typography||{})[name]);
show(head(DATA.title),DATA.summary&&el("p",{class:"quiet"},DATA.summary),
  colours.length>0&&el("section",null,el("h2",null,T("颜色","Colours")),el("div",{class:"hues"},colours.map(([name,value])=>el("div",null,el("i",{style:{background:value}}),el("b",null,name),el("small",null,value))))),
  type.length>0&&el("section",null,el("h2",null,T("字体","Type")),type.map(name=>el("div",{class:"type"},el("p",{style:{"font-family":DATA.typography[name]}},LETTERS),el("span",{class:"quiet"},names[name]+" · "+DATA.typography[name])))),
  (DATA.patterns||[]).length>0&&el("section",null,el("h2",null,T("常用的做法","Patterns")),el("ul",{class:"lines"},DATA.patterns.map(pattern=>el("li",null,pattern)))),
  !DATA.id&&none(T("还没有设计规范。在 Weft 的「原型」里建一份，这里就能看到。","There is no design system yet. Make one under Prototypes in Weft and it shows here.")),
  DATA.id&&el("div",{class:"foot"},el("span",{class:"quiet"},T("颜色和字体都照它来","Its colours and letters, exactly")),
    go(T("照它做","Build with it"),()=>tell("ui/message",{role:"user",text:`Build the interface with my Weft design system “${DATA.title}” (${DATA.id}). Use its colours and typefaces exactly as they are.`}))));
