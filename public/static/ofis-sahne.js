'use strict';
(() => {
  const scene = document.querySelector('.of-scene');
  const find = key => scene.querySelector('[data-' + key + ']');
  const canvas = scene.querySelector('canvas');
  const c = canvas.getContext('2d');
  const agents = JSON.parse(document.querySelector('[data-of-data]').textContent);
  const ids = ['studyo','uretim','moderasyon','salon','resepsiyon','bodrum','oryantasyon'];
  const rooms = ids.map((id,i) => ({
    x: (i%3)*825, y: Math.floor(i/3)*590,
    title: document.querySelector('[data-room-id="'+id+'"] h2')?.textContent,
    color: ['#8360df','#ed427a','#477bcd','#16ac80','#dc8d22','#ce6241','#269cad'][i],
    people: agents.filter(a => a.room === id)
  })).filter(r => r.people.length);
  const order = rooms.flatMap(r => r.people);
  let index = order.findIndex(a => a.id === 'eren'), timer;
  let ox, oy, scale, width, height;
  const project = (x,y,z=0) => [ox + (x-y)*.91, oy + (x+y)*.385-z];
  function path(points, fill, stroke, thickness=1) {
    c.beginPath();
    points.forEach(([x,y],i) => i ? c.lineTo(x,y) : c.moveTo(x,y));
    if (fill) { c.closePath(); c.fillStyle = fill; c.fill(); }
    if (stroke) { c.lineWidth = thickness; c.strokeStyle = stroke; c.stroke(); }
  }
  const line = (a,b,color,w) => path([project(...a),project(...b)],null,color,w);
  const plane = (x,y,z,w,d,color) => path([[x,y],[x+w,y],[x+w,y+d],[x,y+d]].map(p=>project(...p,z)),color);
  function solid(x,y,z,w,d,h,top,front,side) {
    const p = (u,v,t) => project(x+u,y+v,z+t);
    path([p(0,d,0),p(w,d,0),p(w,d,h),p(0,d,h)],front);
    path([p(w,0,0),p(w,d,0),p(w,d,h),p(w,0,h)],side);
    plane(x,y,z+h,w,d,top);
  }
  function oval(x,y,w,h,color) {
    c.beginPath(); c.ellipse(x,y,w,h,0,0,Math.PI*2); c.fillStyle = color; c.fill();
  }
  function shade(x,y,r,color) {
    const g = c.createRadialGradient(x-r*.36,y-r*.55,1,x,y,r*1.13);
    g.addColorStop(0,'#fff'); g.addColorStop(.32,color); g.addColorStop(.72,color); g.addColorStop(1,'#422f3266');
    return g;
  }
  function wall(x,y,u,v,door=false,front=false) {
    const n = u ? 9 : 6;
    const p = (i,z) => project(x+u*i/n,y+v*i/n,z);
    for(let i=0;i<n;i++) {
      if(door && i===2) continue;
      path([p(i,1),p(i+1,1),p(i+1,183),p(i,183)],front?'#c9dff335':'#dbe8f36b');
      path([p(i,155),p(i+1,103),p(i+1,111),p(i,163)],'#ffffff33');
      path([p(i,0),p(i+1,0)],null,'#313034',3);
    }
    for(let i=0;i<=n;i++) {
      path([p(i,0),p(i,183)],null,i===0||i===n?'#232124':'#363334aa',i===0||i===n?5:1.8);
    }
    path([p(0,183),p(n,183)],null,'#251f20',5);
    path([p(0,185),p(n,185)],null,'#584f49',1);
  }
  function plant(x,y) {
    const [a,b] = project(x,y);
    oval(a+4,b,22,8,'#41312730');
    path([[a-15,b-27],[a+15,b-27],[a+10,b],[a-10,b]],'#b8754e');
    oval(a,b-27,15,6,'#704435');
    for(let j=-3;j<=3;j++) {
      c.save(); c.translate(a,b-25); c.rotate(j*.37);
      oval(0,-19,6,22,j%2?'#48664b':'#75955f'); c.restore();
    }
  }
  function person(x,y,a,color,i) {
    const [u,v] = project(x,y);
    oval(u,v+2,39,14,'#37242730');
    line([x,y,0],[x,y,36],'#33313b',6);
    solid(x-18,y-18,29,36,36,7,'#4b4850','#2d2930','#21212a');
    c.fillStyle='#28252c'; c.beginPath(); c.roundRect(u-19,v-78,52,49,9); c.fill();
    for(const dx of [-11,9]) {
      oval(u+dx-6,v-26,7,17,'#383544');
      oval(u+dx-10,v-12,10,6,'#f4eee3');
    }
    oval(u,v-56,21,24,shade(u,v-56,25,color));
    for(const dx of [-16,16]) {
      path([[u+dx,v-63],[u+dx-11,v-46]],null,color,12);
      oval(u+dx-12,v-45,6,6,a.skin);
    }
    oval(u,v-87,22,22,a.hair);
    if(i%3===0) oval(u+7,v-110,11,11,a.hair);
    oval(u-4,v-82,19,17,shade(u-4,v-82,23,a.skin));
    path([[u-23,v-88],[u-14,v-103],[u+8,v-103],[u+20,v-78],[u+2,v-93]],a.hair);
    for(const dx of [-15,-2]) oval(u+dx,v-82,2.1,3,'#302526');
    path([[u-12,v-74],[u-9,v-73],[u-6,v-74]],null,'#965847',1.4);
    if(i%3===1) {
      for(const dx of [-15,-2]) {
        c.beginPath(); c.arc(u+dx,v-82,5.8,0,Math.PI*2); c.strokeStyle='#493531'; c.stroke();
      }
    }
  }
  function room(r,pins) {
    const {x,y,people,color} = r;
    const rows = Math.max(2,Math.ceil(people.length/4));
    const depth = rows*210;
    plane(x+5,y+9,0,670,depth,'#563e3338');
    plane(x,y,0,670,depth,'#c6bfbe');
    for(let j=0;j<depth;j+=32) plane(x,y+j,0,670,1,'#a59a9a65');
    plane(x,y+depth-10,0,670,9,color);
    wall(x,y,670,0); wall(x,y,0,depth);
    plant(x+40,y+38);
    for(let k=0;k<rows;k++) {
      const group = people.slice(k*4,k*4+4);
      if(!group.length) continue;
      const cy = y+68+k*210;
      const start = x+335-72*group.length;
      const w = 144*group.length;
      plane(start+8,cy+19,1,w,86,'#49353235');
      group.forEach((a,i) => person(start+72+i*144,cy,a,color,i+k));
      for(const leg of [start+10,start+w-18]) {
        solid(leg,cy+34,0,9,65,47,'#eee','#aba7a6','#807d7e');
      }
      solid(start,cy+26,46,w,79,6,'#d8ac78','#ad7344','#965f36');
      plane(start,cy+91,53,w,5,color);
      group.forEach((a,i) => {
        const cx = start+72+i*144;
        solid(cx-19,cy+31,53,38,23,2,'#cac7c3','#888','#555');
        const p = (dx,dy,z) => project(cx+dx,cy+dy,z);
        path([p(-19,54,55),p(19,54,55),p(19,62,81),p(-19,62,81)],'#777678');
        path([p(-18,54,56),p(18,54,56),p(18,62,80),p(-18,62,80)],'#a6a5a6');
        oval(...p(0,58,68),3,3,'#eee');
        solid(cx+31,cy+50,53,9,9,12,'#664b32','#fff','#ddd');
        pins.push({a,color,point:p(0,91,33)});
      });
      line([start+30,cy+62,184],[start+w-30,cy+62,184],'#fffdf4',5);
      for(const px of [start+30,start+w-30]) line([px,cy+62,184],[px,cy+62,222],'#51483f',1);
    }
    wall(x+670,y,0,depth,false,true); wall(x,y+depth,670,0,true,true);
  }

  function draw() {
    const selected = order[index];
    const current = rooms.find(r => r.people.includes(selected));
    width = scene.clientWidth; height = scene.clientHeight;
    const ratio = Math.min(devicePixelRatio,2);
    canvas.width = width*ratio; canvas.height = height*ratio;
    scale = Math.max(.66, Math.min(width/1140,height/650));
    const n = current.people.indexOf(selected);
    const mobile = width < 760;
    const targetX = current.x + (mobile ? 335 + 144*(n%4-(Math.min(4,current.people.length-4*Math.floor(n/4))-1)/2) : 335);
    const targetY = current.y + (mobile ? Math.floor(n/4)*210+124 : 210);
    ox = width*(mobile ? .52 : .58)/scale-(targetX-targetY)*.91;
    oy = height*(mobile ? .39 : .61)/scale-(targetX+targetY)*.385;
    c.setTransform(scale*ratio,0,0,scale*ratio,0,0);
    c.lineCap='round';
    c.fillStyle='#dfb784'; c.fillRect(0,0,width/scale,height/scale);
    const woods = ['#e6c394','#deb482','#dfb988','#e2b984','#d7ac7c'];
    for(let j=-60;j<110;j++) {
      const y = j*28;
      plane(-1400,y,0,5300,28,woods[Math.abs(j)%5]);
      line([-1400,y,0],[3900,y,0],'#81522936',1);
      for(let i=0;i<14;i++) {
        const x = -1400+i*375+(j%3)*125;
        line([x,y,0],[x,y+28,0],'#81522939',1);
        line([x+6,y+8,0],[x+330,y+9,0],'#fff2c930',1.5);
      }
    }
    solid(-280,-230,0,3150,15,340,'#afa49a','#f6f2eb','#ccc');
    solid(-280,-230,0,15,2250,340,'#afa49a','#ccc','#ede8e2');
    for(let i=0;i<4;i++) {
      const x = i*825-145;
      for(let j=0;j<26;j++) solid(x+j*9,-214,0,7,4,243,'#d7a070','#a06a47','#664027');
      const [u,v] = project(x+23,-207,117);
      c.save(); c.transform(1,.423,0,1,u,v);
      c.fillStyle='#2c2525'; c.fillRect(-9,-34,182,50);
      c.fillStyle='#fff'; c.font='bold 31px Arial'; c.fillText('ytconsole',9,2); c.restore();
      plant(x+265,-164);
      for(let j=0;j<5;j++) solid(x+370,-207,j*38,145,41,5,'#c58f5f','#91603e','#885032');
      for(const dx of [371,512]) line([x+dx,-166,0],[x+dx,-166,155],'#292727',3);
    }
    const pins = [];
    for(const r of rooms) {
      const [u,v] = project(r.x+335,r.y+210);
      if(u < -550 || u > width/scale+550 || v < -240 || v > height/scale+450) continue;
      room(r,pins);
    }
    const light = c.createLinearGradient(0,0,width/scale,height/scale);
    light.addColorStop(0,'#fffdf53b'); light.addColorStop(.55,'#fff8f300'); light.addColorStop(1,'#64332421');
    c.fillStyle=light; c.fillRect(0,0,width/scale,height/scale);
    const list = [];
    for(const {a,color,point:[x,y]} of pins) {
      const px=x*scale, py=y*scale;
      if(px<48 || px>width-48 || py<12 || py>height-12) continue;
      const b = document.createElement('button');
      b.type='button'; b.className='of-pin';
      b.style.left=px+'px'; b.style.top=py+'px';
      b.style.setProperty('--team',color);
      b.textContent = a.title;
      b.title = a.name + ' · ' + a.title;
      b.setAttribute('aria-pressed', String(a===selected));
      b.onclick=() => {
        stop();
        if(a===selected) find('profile').click();
        else { index=order.indexOf(a); draw(); find('profile').focus({preventScroll:true}); }
      };
      list.push(b);
    }
    find('pins').replaceChildren(...list);
    scene.style.setProperty('--team',current.color);
    find('team').textContent=current.title;
    find('index').textContent=(index+1)+' / '+order.length;
    find('profile').textContent=selected.title;
    find('profile').dataset.agent=selected.id;
    const desk=document.querySelector('.of-agent[data-agent="'+selected.id+'"]');
    find('person').textContent=[selected.name,desk.querySelector('[data-status]').textContent,desk.querySelector('.of-val')?.textContent].filter(Boolean).join(' · ');
  }
  function step(delta) { index=(index+delta+order.length)%order.length; draw(); }
  function stop() {
    clearInterval(timer); timer=null;
    find('play').textContent='▶'; find('play').setAttribute('aria-label','Turu başlat');
  }
  find('prev').onclick=()=>{ stop(); step(-1); };
  find('next').onclick=()=>{ stop(); step(1); };
  find('profile').onclick=stop;
  find('room').onclick=()=>{
    stop();
    const i=rooms.findIndex(r=>r.people.includes(order[index]));
    index=order.indexOf(rooms[(i+1)%rooms.length].people[0]); draw();
  };
  find('play').onclick=()=>{
    if(timer) return stop();
    find('play').textContent='Ⅱ'; find('play').setAttribute('aria-label','Turu durdur');
    timer=setInterval(()=>step(1),3500);
  };
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) stop(); });
  new ResizeObserver(draw).observe(scene);
  document.addEventListener('ofis-refresh',draw);
})();
