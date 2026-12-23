// Pictograms only.
const vector=(id,w,h,layers,fit='contain')=>({id,kind:'vector',viewBox:[0,0,w,h],fit,layers})
const solid=(fill,commands)=>({fill,commands,fillRule:'nonzero'})
const stroke=(commands,color,width)=>({commands,fill:'none',fillRule:'nonzero',
  stroke:{color,width,cap:'round',join:'round'}})
function oval(x,y,a,b){
  const u=Math.round(a*.5523),v=Math.round(b*.5523)
  return [['M',x-a,y],['C',x-a,y-v,x-u,y-b,x,y-b],['C',x+u,y-b,x+a,y-v,x+a,y],
    ['C',x+a,y+v,x+u,y+b,x,y+b],['C',x-u,y+b,x-a,y+v,x-a,y],['Z']]
}
export const components={
  Chevron:{params:{},body:vector('arrowInk',68,81,[solid('#006DB8',
    [['M',0,0],['L',34,45],['L',68,0],['L',68,36],['L',34,81],['L',0,36],['Z']])],'stretch')},
  Metro:{params:{},body:vector('metroArt',40,40,[
    solid('#FFFFFF',[['M',0,40],['L',0,17],['C',0,0,40,0,40,17],['L',40,40],['Z']]),
    stroke([['M',4,35],['L',4,18],['C',4,2,36,2,36,18],['L',36,35]],'#505050',3),
    solid('#505050',[['M',11,28],['L',11,16],['Q',11,12,15,12],['L',25,12],['Q',29,12,29,16],
      ['L',29,28],['L',27,30],['L',31,38],['L',28,38],['L',23,31],['L',17,31],['L',12,38],['L',9,38],['L',13,30],['Z']]),
    solid('#FFFFFF',[['M',14,17],['L',26,17],['L',26,23],['L',14,23],['Z'],...oval(15,27,2,2),...oval(25,27,2,2)])
  ])}
}
export const tip=vector('tip',40,40,[stroke([['M',20,3],['L',20,37],['M',4,21],['L',20,37],['L',36,21]],'#FFFFFF',5)])
