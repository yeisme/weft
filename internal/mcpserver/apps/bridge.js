(function(){
  const PROTOCOL={{protocol}},APP_URI={{uri}},CAP_NONCE={{nonce}};
  const ALLOWED=new Set(["ui/report-ready","ui/update-model-context","ui/message","ui/request-action"]);
  let seq=1;
  window.weftBridge={send(method,params){
    if(!ALLOWED.has(method))throw new Error("disallowed MCP App bridge method: "+method);
    window.parent.postMessage({jsonrpc:"2.0",id:"weft-"+seq++,method,params:Object.assign({},params,{protocol:PROTOCOL,uri:APP_URI,capability_nonce:CAP_NONCE})},"*");
  }};
  window.addEventListener("DOMContentLoaded",()=>window.weftBridge.send("ui/report-ready",{ready:true}));
})();
