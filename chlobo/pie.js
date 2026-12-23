/* A small orthographic renderer for the five bevelled 3D sectors.
   Works in Canvas2D, including browsers without WebGL. +Y faces the viewer, +Z up. */
function makePie(amounts) {
  const {PI,cos,sin,hypot,asin,max,min,exp,ceil,floor}=Math, tau=2*PI;
  const styles=[
    [[255,86,166],[240,19,110],[156,5,88]],
    [[255,194,54],[255,143,16],[235,73,7]],
    [[163,112,255],[132,75,248],[75,29,192]],
    [[83,201,255],[28,151,255],[31,73,195]],
    [[70,239,185],[9,202,178],[8,129,151]]
  ];
  const clamp=x=>min(1,max(0,x));
  let start=.306*PI;
  const sectors=amounts.map((percent,i)=>{
    const span=percent*.01*tau, mid=start+span/2;
    start+=span;
    const verts=[], idx=[], a=-span/2, b=span/2, gap=.022;
    const ro=.999, ri=.371, bevel=.066, cr=.089, h=.157;
    const oa=a+asin((gap+cr)/(ro-cr)), ia=a+asin((gap+cr)/(ri+cr));
    const ob=-oa, ib=-ia;
    const ox=(ro-cr)*cos(oa),oy=(ro-cr)*sin(oa);
    const ix=(ri+cr)*cos(ia),iy=(ri+cr)*sin(ia);
    const N=Math.ceil(49*span), K=12, M=16;
    let prev;
    function border(d,z,nz,ns) {
      const ring=[];
      function pt(x,y,t) {ring.push(verts.length);verts.push([x,y,z,cos(t)*ns,sin(t)*ns,nz]);}
      function arc(x,y,r,s,e,count,inward=0) {
        for(let j=0;j<count;j++){
          let t=s+(e-s)*j/count;pt(x+r*cos(t),y+r*sin(t),t+inward);
        }
      }
      function cut(sign){
        for(let j=0;j<M;j++){
          const t=sign<0?j/M:1-j/M, u=a-PI/2;
          pt(ix+(ox-ix)*t+(cr-d)*cos(u),-sign*(iy+(oy-iy)*t+(cr-d)*sin(u)),-sign*u);
        }
      }
      cut(-1);arc(ox,oy,cr-d,a-PI/2,oa,K);arc(0,0,ro-d,oa,ob,N);
      arc(ox,-oy,cr-d,ob,b+PI/2,K);cut(1);
      arc(ix,-iy,cr-d,b+PI/2,ib+PI,K);arc(0,0,ri+d,ib,ia,N,PI);
      arc(ix,iy,cr-d,ia+PI,a+PI*1.5,K);
      if(prev) for(let j=0;j<ring.length;j++){
        let k=(j+1)%ring.length;
        idx.push(prev[j],ring[j],prev[k],ring[j],ring[k],prev[k]);
      }
      prev=ring;
      return ring;
    }
    // Construct the top face with arc strips and corner fans.
    const face=border(bevel,h,1,0);
    const outer=M+K,inner=3*K+2*M+N;
    const cx=[ix,ox,ox,ix],cy=[iy,oy,-oy,-iy];
    const corners=cx.map((x,j)=>{verts.push([x,cy[j],h,0,0,1]);return verts.length-1});
    const loop=j=>face[j%face.length];
    function fan(c,j,n){for(let k=j;k<j+n;k++)idx.push(c,loop(k),loop(k+1))}
    fan(corners[1],M,K);fan(corners[2],outer+N,K);
    fan(corners[3],inner-K,K);fan(corners[0],inner+N,K);
    fan(corners[0],0,M);fan(corners[3],outer+N+K,M);
    idx.push(corners[0],face[M],corners[1],corners[3],corners[2],face[outer+N+K]);
    for(let j=0;j<N;j++){
      let o=outer+j,p=inner+N-j;
      idx.push(face[o],face[o+1],face[p],face[p],face[o+1],face[p-1]);
    }
    idx.push(corners[0],corners[1],face[outer],corners[0],face[outer],face[inner+N],
             corners[2],corners[3],face[inner],corners[2],face[inner],face[outer+N]);
    for(let j=1;j<=13;j++){
      let t=j*PI/26;border(bevel*(1-sin(t)),h-bevel*(1-cos(t)),cos(t),sin(t));
    }
    for(let j=1;j<=4;j++)border(-.006*sin(j*PI/4),(h-bevel)*(1-j/2),.065*cos(j*PI/4),1);
    for(let j=1;j<=7;j++){
      let t=j*PI/14;border(bevel*(1-cos(t)),-h+bevel*(1-sin(t)),-sin(t),cos(t));
    }
    return {verts,idx,mid,style:styles[i],buf:new Float32Array(verts.length*6)};
  });
  let W,H,pixels,depth,ids;
  function render(w,spin=0,lifts=[],tilt=.727,roll=-.126) {
    if(w!==W){
      W=w;H=Math.round(w*.9);
      pixels=new Uint8ClampedArray(W*H*4);depth=new Float32Array(W*H);ids=new Uint8Array(W*H);
    }
    const scale=W/2.45, liftY=Math.sqrt(1-tilt*tilt),cr=cos(roll),sr=sin(roll);
    pixels.fill(0);depth.fill(-5);ids.fill(0);
    const labels=[];
    for(let s=0;s<sectors.length;s++) {
      let {verts,idx,mid,style,buf}=sectors[s];
      const ang=mid+spin, co=cos(ang),si=sin(ang), lift=lifts[s]||0;
      const [top,side,base]=style, spread=.013+lift*.093;
      const lx=(.70+spread)*co,ly=(.70+spread)*si*tilt-(.166+lift*.16)*liftY;
      labels.push([.5+(lx*cr-ly*sr)/2.45,.5+(lx*sr+ly*cr)/(2.45*.9)]);
      for(let v=0,j=0;v<verts.length;v++,j+=6){
        const t=verts[v],x=(t[0]+spread)*co-t[1]*si,y=(t[0]+spread)*si+t[1]*co,
        z=t[2]+lift*.16,py=y*tilt-z*liftY;
        buf[j]=W*.5+(x*cr-py*sr)*scale;
        buf[j+1]=H*.5+(x*sr+py*cr)*scale;
        buf[j+2]=y*liftY+z*tilt;
        const nx=t[3]*co-t[4]*si,ny=t[3]*si+t[4]*co,nz=t[5];
        const vn=ny*liftY+nz*tilt;
        const k=clamp(1-nz*.90-t[2]*.87),f=clamp(.10-4.25*t[2]-.3*nz+.25*nx);
        const inside=clamp(.65-(nx*x+ny*y)*.83);
        const a=.055-.19*x-.102*y+.055*lift-.21*inside*k+.08*ny-.052*nx;
        // Softbox highlights and reflected horizon on the polished bevel.
        const light1=exp(-30*(nx+.41)**2-160*(ny-.24)**2);
        const light2=exp(-62*(nx-.59)**2-260*(ny-.25)**2);
        const stripe=exp(-142*(nx+.55)**2)*clamp(ny*3)*clamp(1.1-1.7*nz);
        const sheen=clamp((light1*.98+light2*.82)*clamp(nz*3)
          + stripe*.53 + .64*exp(-146*(nz-.94)**2)*clamp(.5-.6*ny-.5*nx)
          + .17*exp(-170*(nz+.08)**2)+.42*(1-clamp(vn))**4+.19*exp(-100*(nz-.18)**2));
        for(let c=0;c<3;c++){
          const q=top[c]*(1-k)+(side[c]*(1-f)+base[c]*f)*k;
          const tone=q+a*(a>0?255-q:q*.88)+a*32;
          buf[j+3+c]=tone+(255-tone)*sheen;
        }
      }
      // Z-buffer with interpolated vertex colour, plus a per-pixel slice map for touch.
      for(let m=0;m<idx.length;m+=3){
        const A=idx[m]*6,B=idx[m+1]*6,C=idx[m+2]*6;
        const ax=buf[A],ay=buf[A+1],bx=buf[B],by=buf[B+1],cx=buf[C],cy=buf[C+1];
        const dx=bx-ax,dy=by-ay,ex=cx-ax,ey=cy-ay,det=dx*ey-ex*dy;
        if(det<=.0001)continue;
        const left=max(0,ceil(min(ax,bx,cx))),right=min(W-1,floor(max(ax,bx,cx))),
              up=max(0,ceil(min(ay,by,cy))),down=min(H-1,floor(max(ay,by,cy)));
        const du=ey/det,dv=-dy/det,uy=-ex/det,vy=dx/det;
        for(let yy=up;yy<=down;yy++){
          let u=(left-ax)*du+(yy-ay)*uy,v=(left-ax)*dv+(yy-ay)*vy;
          for(let xx=left,p=yy*W+xx;xx<=right;xx++,p++,u+=du,v+=dv){
            if(u<-.00001||v<-.00001||u+v>1.00001)continue;
            const r=1-u-v,d=r*buf[A+2]+u*buf[B+2]+v*buf[C+2];
            if(d<depth[p])continue;
            depth[p]=d;ids[p]=s+1;
            const l=p*4;
            pixels[l]=r*buf[A+3]+u*buf[B+3]+v*buf[C+3];
            pixels[l+1]=r*buf[A+4]+u*buf[B+4]+v*buf[C+4];
            pixels[l+2]=r*buf[A+5]+u*buf[B+5]+v*buf[C+5];pixels[l+3]=255;
          }
        }
      }
    }
    return {pixels,labels,W,H};
  }
  return {render,hit:(x,y)=>ids?.[floor(y*H)*W+floor(x*W)]-1};
}
