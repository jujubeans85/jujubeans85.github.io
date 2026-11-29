const drops = {
  "free": {
    "title": "Any set · reusable drop",
    "cue": "Local radio · works before any wildcard",
    "dry": [
      "Live from South central (Coast). I’ve got street cred. The street has asked for it back.",
      "South central (Coast). I run this block. On Tuesdays. When the strata bloke’s away.",
      "I picked the last three. This one got in through the laundry window.",
      "I’ve left the receipt on this one. See what you reckon."
    ],
    "cheese": [
      "South central (Coast), make some noise! Sorry, that was the neighbour. Make substantially less noise.",
      "Straight outta South central (Coast)! Had to turn around. Left the green bags on the kitchen bench.",
      "That’s three certified favourites. And now… a fourth song! The maths department is absolutely flying.",
      "The crew’s outside in a blacked-out ride. Mum’s put the sunshade up. Lovely woman."
    ]
  }
};
const demos=[
  {id:'d1',name:'Jetty After Dark',kind:'fav',src:'audio/jetty.mp3'},
  {id:'d2',name:'Spool Return',kind:'fav',src:'audio/spool.mp3'},
  {id:'d3',name:'Servo Coffee',kind:'fav',src:'audio/servo.mp3'},
  {id:'d4',name:'Gravel Disco',kind:'wild',src:'audio/gravels.mp3'}];
function shuffled(items,random=Math.random){
  const out=[...items];
  for(let n=out.length-1;n>0;n--){const j=Math.floor(random()*(n+1));[out[n],out[j]]=[out[j],out[n]]}
  return out;
}
function buildSet(tracks,random=Math.random){
  const fav=shuffled(tracks.filter(t=>t.kind==='fav'),random), wild=shuffled(tracks.filter(t=>t.kind==='wild'),random);
  const seq=[];
  while(fav.length){seq.push(...fav.splice(0,3));if(wild.length)seq.push({type:'break'},wild.shift());else if(fav.length)seq.push({type:'break'})}
  if(!seq.length){while(wild.length){seq.push(...wild.splice(0,3));if(wild.length)seq.push({type:'break'})}}
  return seq;
}
function extension(mime,file=''){
  if(/mp4|m4a/.test(mime))return 'm4a';if(/mpeg/.test(mime))return 'mp3';
  if(/wav/.test(mime))return 'wav';if(/webm/.test(mime))return 'webm';if(/ogg/.test(mime))return 'ogg';
  return (file||'').match(/\.(mp3|m4a|wav|ogg|webm|aac|flac)$/i)?.[1].toLowerCase()||'audio';
}
if(typeof module!=='undefined')module.exports={buildSet,shuffled,drops,demos,extension};
