/* Local-only WGS84 plot. The same file runs in Safari and Android WebView. */
(function () {
  "use strict";
  const width = 400, height = 230, metersPerDegree = 6371008.8 * Math.PI / 180;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrapLon = v => ((v + 180) % 360 + 360) % 360 - 180;
  const valid = p => p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180;
  const attr = (tag, attrs) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
    return e;
  };
  function node(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function create(host,{mode="run"}={}) {
    const shell=node("section","track-map"),toolbar=node("div","tm-tools"),meta=node("p","tm-meta");
    const plot=attr("svg",{viewBox:"0 0 400 230",class:"tm-plot",tabindex:"0",role:"group","aria-label":"本地坐标图，方向键平移，加减键缩放"});
    const legend=node("p","tm-legend"), coords=node("p","tm-coords"), empty=node("p","tm-empty");
    const controls=node("div","tm-control"),caption=node("div","tm-caption");
    let points=[], world=[],center={x:0,y:0}, scale=1, baseLat=0, baseLon=0, xUnit=metersPerDegree;
    let initial=true,manual=false,ended=false,prevSignature="",drag=null,distance=null;
    const pointers=new Map(), listeners=new Set();
    function button(text, aria, fn) {
      const b=node("button","tm-btn",text);b.type="button";b.setAttribute("aria-label",aria);b.title=aria;
      b.addEventListener("click",fn);return b;
    }
    function lonlat() {return {lat:clamp(baseLat-center.y/metersPerDegree,-90,90),lon:wrapLon(baseLon+center.x/xUnit)};}
    function viewport(){
      return {center:lonlat(),metersPerPixel:scale,width,height,points:points.slice(),ended};
    }
    function gridStep(n) {
      const mag=Math.pow(10,Math.floor(Math.log10(n)));
      return (n/mag>=5?5:n/mag>=2?2:1)*mag;
    }
    function line(x1,y1,x2,y2,cls) { return attr("line",{x1,y1,x2,y2,class:cls}); }
    function label(x,y,text,cls) {const e=attr("text",{x,y,class:cls});e.textContent=text;return e;}
    function windowScale(s) {return clamp(s,.03,100000);}
    function render() {
      const has=world.length>0;
      for(const b of toolbar.querySelectorAll("button")) b.disabled=!has;
      plot.style.display=has?"block":"none"; empty.hidden=has;legend.hidden=!has;meta.hidden=!has;coords.hidden=!has;
      plot.replaceChildren();
      if(!has){for(const fn of listeners)fn(viewport());return;}
      const xy=p=>({x:(p.x-center.x)/scale+width/2,y:(p.y-center.y)/scale+height/2});
      const step=gridStep(scale*90), minX=center.x-width/2*scale, minY=center.y-height/2*scale;
      const fx=((Math.ceil(minX/step)*step)-minX)/scale, fy=((Math.ceil(minY/step)*step)-minY)/scale;
      for(let x=fx;x<=width;x+=step/scale)plot.append(line(x,0,x,height,"tm-grid"));
      for(let y=fy;y<=height;y+=step/scale)plot.append(line(0,y,width,y,"tm-grid"));
      const positions=world.map(xy);
      if(mode==="run"&&positions.length>1){
        const path=positions.map((p,i)=>(i===0||points[i].at-points[i-1].at>180000?"M":"L")+p.x.toFixed(2)+" "+p.y.toFixed(2)).join(" ");
        plot.append(attr("path",{d:path,class:"tm-route"}));
      }
      const start=positions[0],end=positions[positions.length-1];
      if(mode==="location"){
        const accuracy=points[points.length-1].accuracy;
        if(Number.isFinite(accuracy)&&accuracy>0)plot.append(attr("circle",{cx:end.x,cy:end.y,r:Math.min(12000,accuracy/scale),class:"tm-accuracy"}));
        plot.append(attr("circle",{cx:end.x,cy:end.y,r:6,class:"tm-pin"}));
      } else {
        plot.append(attr("circle",{cx:start.x,cy:start.y,r:7,class:"tm-start"}));
        if(positions.length>1)plot.append(attr("circle",{cx:end.x,cy:end.y,r:4.5,class:"tm-end"}));
      }
      plot.append(label(13,23,"↑ 北","tm-compass"));
      const len=gridStep(scale*90), right=width-15, lower=height-15;
      plot.append(line(right-len/scale,lower,right,lower,"tm-bar"),line(right-len/scale,lower-3,right-len/scale,lower+1,"tm-bar"),line(right,lower-3,right,lower+1,"tm-bar"));
      const unit=len>=1000?(len/1000)+" 公里":Math.round(len*100)/100+" 米";
      const barLabel=label(right,lower-7,unit,"tm-bar-label");barLabel.setAttribute("text-anchor","end");plot.append(barLabel);
      const middle=lonlat();coords.textContent="图心纬度 "+middle.lat.toFixed(5)+" · 经度 "+middle.lon.toFixed(5);
      legend.textContent=mode==="location"?"● 共享位置"+((points.length && points[points.length-1].accuracy)>0?" · 圆圈为定位精度范围":""):
        positions.length===1?"● 首个定位点，尚无可连成的路线":"● 起点　◉ "+(ended?"结束点":"最近点");
      plus.disabled=scale<=.03001;minus.disabled=scale>=99999;
      for(const fn of listeners)fn(viewport());
    }
    function fit(){
      if(!world.length)return;
      let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity;
      for(const p of world){a=Math.min(a,p.x);b=Math.max(b,p.x);c=Math.min(c,p.y);d=Math.max(d,p.y);}
      const acc=Number.isFinite(points[points.length-1].accuracy)?points[points.length-1].accuracy:0;
      center={x:(a+b)/2,y:(c+d)/2};
      scale=windowScale(Math.max((b-a)/(width-70),(d-c)/(height-68),(mode==="location"?Math.max(100,acc*2.6):55)/(height-65)));
      manual=false;render();
    }
    function zoom(mult,x=width/2,y=height/2){
      if(!world.length)return;
      const next=windowScale(scale/mult);center.x+=(x-width/2)*(scale-next);center.y+=(y-height/2)*(scale-next);
      scale=next;manual=true;render();
    }
    function shift(dx,dy){if(world.length){center.x-=dx*scale;center.y-=dy*scale;manual=true;render();}}
    const minus=button("−","缩小地图",()=>zoom(1/1.65)),plus=button("＋","放大地图",()=>zoom(1.65)),reset=button(mode==="location"?"回到位置":"查看全程","重置地图视野",fit);
    toolbar.append(minus,plus,reset);controls.append(node("strong",null,mode==="location"?"位置图":"路线图"),toolbar);
    meta.textContent="WGS84 · 离线坐标图，无街道底图";empty.textContent=mode==="location"?"尚无共享定位点。":"尚无可绘制的轨迹点。";
    caption.append(legend,coords,meta);shell.append(controls,plot,empty,caption);host.append(shell);
    function pos(e){const r=plot.getBoundingClientRect();return {x:(e.clientX-r.left)*width/r.width,y:(e.clientY-r.top)*height/r.height};}
    function spread(){const [a,b]=pointers.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):null;}
    plot.addEventListener("pointerdown",e=>{if(!world.length)return;const p=pos(e);pointers.set(e.pointerId,p);plot.setPointerCapture(e.pointerId);drag=p;distance=spread();});
    plot.addEventListener("pointermove",e=>{
      if(!pointers.has(e.pointerId))return;
      const p=pos(e);pointers.set(e.pointerId,p);
      if(pointers.size>=2){const s=spread(),[a,b]=pointers.values();if(distance>1&&s>1)zoom(s/distance,(a.x+b.x)/2,(a.y+b.y)/2);distance=s;}
      else if(drag)shift(p.x-drag.x,p.y-drag.y);
      drag=p;
    });
    const released=e=>{pointers.delete(e.pointerId);drag=pointers.values().next().value||null;distance=spread();};
    for(const name of ["pointerup","pointercancel","lostpointercapture"])plot.addEventListener(name,released);
    plot.addEventListener("keydown",e=>{
      const arrows={ArrowLeft:[40,0],ArrowRight:[-40,0],ArrowUp:[0,36],ArrowDown:[0,-36]};
      if(arrows[e.key])shift(...arrows[e.key]);else if(["+","="].includes(e.key))zoom(1.65);else if(e.key==="-")zoom(1/1.65);else if(e.key==="Home")fit();else return;
      e.preventDefault();
    });
    function update(raw,{ended:isEnded=false}={}){
      const next=Array.isArray(raw)?raw.filter(valid):[];
      const firstPoint=next[0] || {}, lastPoint=next[next.length-1] || {};
      const signature=[next.length,firstPoint.at,lastPoint.at,lastPoint.lat,lastPoint.lon,lastPoint.accuracy,isEnded].join("|");
      if(!initial && prevSignature===signature && next.every((p,i)=>{
        const old=points[i];
        return old && p.at===old.at && p.lat===old.lat && p.lon===old.lon;
      }))return;
      prevSignature=signature;const old=points.length?lonlat():null;const was=manual;
      initial=false;points=next;ended=isEnded;
      if(!points.length){world=[];manual=false;render();return;}
      baseLat=points[0].lat;baseLon=points[0].lon;xUnit=metersPerDegree*Math.max(.000001,Math.cos(baseLat*Math.PI/180));
      let last=baseLon,sum=0;
      world=points.map(p=>{sum+=wrapLon(p.lon-last);last=p.lon;return {x:sum*xUnit,y:(baseLat-p.lat)*metersPerDegree};});
      if(was&&old){center={x:wrapLon(old.lon-baseLon)*xUnit,y:(baseLat-old.lat)*metersPerDegree};render();}else fit();
    }
    update([]);
    return {update,getViewport:viewport,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},destroy(){listeners.clear();shell.remove();}};
  }
  window.IchibanTrackMap={create};
})();
