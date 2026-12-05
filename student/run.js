(function () {
  "use strict";
  const app=window.HomeworkApp;
  const historyKey="ichiban.student.runs.v1";
  const eraseKey="ichiban.student.location-off.v1";
  let session=null, ui=null, plot=null, watcher=null, tick=null, share=false, lastSent=0;
  let alert="", sequence=0, busy=false, selected=null;
  function tracks() {const data=JSON.parse(localStorage.getItem(historyKey) || "[]"); return Array.isArray(data) ? data : [];}
  function write(run) {
    const history=tracks(), index=history.findIndex(r=>r.id===run.id);
    if(index<0)history.unshift(run);else history[index]=run;
    localStorage.setItem(historyKey,JSON.stringify(history));
  }
  function uid() {
    const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
    const hex=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
  }
  function node(tag,text,cls) {const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}
  function button(title,fn,cls) {const b=node("button",title,cls || "btn");b.type="button";b.onclick=fn;return b;}
  function nextSeq() {sequence=Math.max(Date.now()*100,sequence+1);return sequence;}
  async function flushClear() {
    let pending;
    try {pending=Number(localStorage.getItem(eraseKey));}catch(error){return;}
    if (!pending || !window.StudentFamily.paired()) return;
    try {
      await window.StudentFamily.request("location","DELETE",{seq:pending});
      if(Number(localStorage.getItem(eraseKey))===pending)localStorage.removeItem(eraseKey);
    } catch(error) { /* Retry on the next foreground connection. */ }
  }
  function stopShare() {
    if (!share) return;
    share=false;
    try {localStorage.setItem(eraseKey,String(nextSeq()));flushClear();}catch(error){alert="位置停止更新，服务器上的最后一个位置可能暂未清除。";}
  }
  function segment(a,b) {
    const seconds=(b.at-a.at)/1000;
    if(seconds<=0 || seconds>180)return 0;
    const rad=Math.PI/180, dlat=(b.lat-a.lat)*rad, dlon=(b.lon-a.lon)*rad;
    const h=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2;
    const length=12742000*Math.asin(Math.min(1,Math.sqrt(h)));
    return length<=Math.max(16,12*seconds+Math.max(a.accuracy,b.accuracy)) ? length : 0;
  }
  function statistics(run) {
    let meters=0;
    for(let i=1;i<run.points.length;i++)meters+=segment(run.points[i-1],run.points[i]);
    const seconds=Math.max(0,Math.floor(((run.endedAt || Date.now())-run.startedAt)/1000));
    const speed=seconds ? (meters/seconds*3.6).toFixed(1) : "0.0";
    return (meters/1000).toFixed(2)+" 公里 · "+Math.floor(seconds/60)+"分"+String(seconds%60).padStart(2,"0")+"秒 · 均速 "+speed+" 公里/时";
  }
  function refresh() {
    if(!ui || !ui.panel.isConnected)return;
    const run=session || selected;
    ui.stats.textContent=run ? statistics(run) : "尚无运动记录";
    ui.status.textContent=alert;
    ui.start.disabled=busy;
    ui.start.textContent=session ? "结束并保存" : "开始记录";
    ui.share.hidden=!session || !window.StudentFamily.paired();
    ui.share.textContent=share ? "停止实时共享" : "同时向妈妈共享实时位置";
    ui.share.setAttribute("aria-pressed",String(share));
    ui.upload.hidden=!run || !run.endedAt || !run.points.length;
    ui.upload.disabled=busy || Boolean(run && run.uploaded);
    ui.upload.textContent=run && run.uploaded ? "已发送给妈妈" : "把这次路线发给妈妈";
    ui.remove.hidden=!run || Boolean(session);ui.remove.disabled=busy;
    plot.update(run ? run.points : [],{ended:Boolean(run && run.endedAt)});
  }
  function historyList() {
    if(!ui)return;
    ui.history.replaceChildren();
    let list=[];
    try {list=tracks();}catch(error){alert="无法读取已保存的路线。";}
    for(const item of list) {
      const el=node("option",new Date(item.startedAt).toLocaleString("zh-CN"));el.value=item.id;ui.history.append(el);
    }
    if(selected)ui.history.value=selected.id;
    ui.history.hidden=!list.length || Boolean(session);ui.history.disabled=busy;
  }
  function stop(reason,discardEmpty=false) {
    if (watcher!==null) {navigator.geolocation.clearWatch(watcher);watcher=null;}
    clearInterval(tick);stopShare();
    if(session) {
      session.endedAt=Date.now();selected=session;session=null;
      try {
        if (discardEmpty && !selected.points.length) selected=tracks()[0] || null;
        else write(selected);
        alert=reason || "本次记录已保存到这台设备。";
      }catch(error){alert="本机存储空间不足，记录暂留在本页。";}
    }
    historyList();refresh();
  }
  function start() {
    if(session){stop();return;}
    if(!window.isSecureContext || !navigator.geolocation){alert="定位需要受信任的 HTTPS 和浏览器位置权限。";refresh();return;}
    const run={id:uid(),startedAt:Date.now(),endedAt:null,points:[],uploaded:false};
    session=run;selected=run;lastSent=0;alert="正在等待定位。切到后台或关闭此页会结束本次记录。";
    try{
      watcher=navigator.geolocation.watchPosition(position=>{
        if(session!==run)return;
        const at=Math.round(position.timestamp),c=position.coords;
        const prior=run.points[run.points.length-1];
        if(!Number.isFinite(at)||!Number.isFinite(c.accuracy)||c.accuracy>5000||at<run.startedAt||(prior && at<=prior.at+1000))return;
        const point={lat:c.latitude,lon:c.longitude,accuracy:c.accuracy,at};
        run.points.push(point);
        try {write(run);}catch(error){stop("空间不足，已结束记录。");return;}
        alert=share ? "正在向妈妈共享实时位置。" : "路线正在本机记录。";
        if(share && at-lastSent>=6000){
          lastSent=at;
          window.StudentFamily.request("location","POST",Object.assign({seq:nextSeq()},point)).catch(error=>{
            if(session===run && share){alert=error.message;refresh();}
          });
        }
        refresh();
      },error=>{
        if(session!==run)return;
        if(error.code===1)stop("位置权限未开启。可在浏览器的网站设置允许定位后重新开始。",true);
        else {alert=error.code===3 ? "定位超时，正在等待下一次信号。" : "尚未获得定位信号，请移到开阔处。";refresh();}
      },{enableHighAccuracy:true,maximumAge:0,timeout:20000});
      tick=setInterval(refresh,1000);historyList();refresh();
    }catch(error){stop("无法启动定位，请检查浏览器位置权限。",true);}
  }
  async function upload() {
    const run=selected;
    if(!run || busy || !run.endedAt || !run.points.length)return;
    if(!window.StudentFamily.paired()){alert="请先到「我的」完成家庭配对，再发给妈妈。";refresh();return;}
    busy=true;alert="正在发送本次路线…";historyList();refresh();
    try {
      for(let i=0;i<run.points.length;i+=100) {
        const result=await window.StudentFamily.request("runs","POST",{id:run.id,startedAt:run.startedAt,endedAt:run.endedAt,points:run.points.slice(i,i+100)});
        if(result.removed)throw Error("这次路线已在家长端删除。");
      }
      run.uploaded=true;write(run);alert="已发送，妈妈可以在运动记录中查看。";
    }catch(error){alert=error.message;}
    finally {busy=false;historyList();refresh();}
  }
  function open() {
    const panel=node("div",null,"menu-panel");
    const desc=node("p","点「开始记录」后允许定位。路线、时长和均速保存在本机，离开页面时结束记录。");
    const stats=node("strong"),status=node("output"),map=node("div"),history=node("select");history.setAttribute("aria-label","选择运动记录");
    const begin=button("开始记录",start),send=button("把这次路线发给妈妈",upload,"btn secondary");
    const remove=button("删除本机这次记录",()=>{
      if(!selected || !confirm("从这台设备删除这次运动记录？"))return;
      try{
        const list=tracks().filter(r=>r.id!==selected.id);localStorage.setItem(historyKey,JSON.stringify(list));selected=list[0]||null;alert="本机记录已删除。";
      }catch(error){alert="无法删除本机记录。";}
      historyList();refresh();
    },"text-button");
    const live=button("同时向妈妈共享实时位置",()=>{
      if(share){stopShare();alert="已停止实时共享。";}
      else{share=true;lastSent=0;alert="下次定位起会与妈妈实时共享；结束时停止。";}refresh();
    },"btn secondary");
    history.onchange=()=>{try{selected=tracks().find(r=>r.id===history.value);alert="";refresh();}catch(error){status.textContent="暂时无法读取路线。";}};
    panel.append(desc,begin,status,history,stats,map,remove);
    ui={panel,stats,status,start:begin,share:live,upload:send,history,remove};plot=window.IchibanTrackMap.create(map,{mode:"run"});alert="";
    try {
      const list=tracks();
      for(const run of list) if(!run.endedAt) { const last=run.points[run.points.length-1];run.endedAt=last ? last.at : run.startedAt;write(run); }
      selected=list[0]||null;
    }catch(error){alert="当前浏览器无法读取本机路线。";}
    app.open("运动记录",panel,"keion-2");historyList();refresh();flushClear();
  }
  function leaving() {if(session)stop("页面离开前台，本次记录已结束并保存。");}
  document.addEventListener("visibilitychange",()=>{if(document.hidden)leaving();else flushClear();});
  window.addEventListener("pagehide",leaving);
  window.addEventListener("online",flushClear);
  document.getElementById("dialog").addEventListener("close",()=>{leaving();ui=null;if(plot)plot.destroy();plot=null;});
  window.StudentRun={open};
})();
