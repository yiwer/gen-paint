import {components,tip} from './art.mjs'
// Authoring source. This compiler reads font bytes only. No data or paper dimensions are baked in.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {profile} from './contract.mjs'
import {createHash} from 'node:crypto'
const at=p=>new URL(p,import.meta.url)
const save=(name,v)=>writeFileSync(at(name+'.json'),JSON.stringify(v,null,2)+'\n')
const resources=Object.fromEntries(readdirSync(at('assets/')).filter(s=>s.endsWith('.ttf')).sort().map(file=>{
  const uri='assets/'+file
  return [file.slice(0,-4),{kind:'font',mediaType:'font/ttf',uri,sha256:createHash('sha256').update(readFileSync(at(uri))).digest('hex')}]
}))
const rec=record=>({record}), ref=id=>({id}), table=(id,fields)=>({key:ref(id),map:rec(fields),max:1024})
const schema={version:'types/0.2',root:rec({
  network:rec({
    lines:table('Line',{number:'int'}),
    stops:table('Stop',{name:'string',road:'string',metro:'bool'}),
    patterns:table('Pattern',{lineId:ref('Line'),visits:{list:rec({id:ref('Visit'),seq:'int',stopId:ref('Stop')}),max:36}})
  }),
  operations:rec({byPattern:table('Pattern',{first:'string',last:'string',fareYuan:'int'}),hotline:'string'}),
  installation:rec({area:'string',facing:'string',patternId:ref('Pattern'),visitId:ref('Visit'),sheet:'int',sheets:'int'}),
  format:rec({widthUm:'int',heightUm:'int'})
})}
save('static-schema',schema)
save('input.schema',profile(schema.root))
const cel=cel=>({cel}), C=val=>typeof val==='string'?cel(val):val
const pattern='root.network.patterns[root.installation.patternId]'
const stop='root.network.stops[v.stopId]'
const views=[
  {as:'calls',from:cel(pattern+'.visits'),item:'v',select:{as:'r',fields:{
    visitId:cel('v.id'),seq:cel('v.seq'),stopId:cel('v.stopId'),station:cel(stop),
    label:cel(stop+".name + '（' + "+stop+".road + '）'")
  }},orderBy:[{value:cel('r.seq'),direction:'asc'}]},
  {as:'anchor',from:cel('views.calls.rows'),item:'r',where:cel('r.visitId == root.installation.visitId')}
]
const white='#FFFFFF',blue='#0154A4',yellow='#FFF000',gray='#777777',ink='#322932'
const scaled=(k,n)=>'('+k+' * '+Math.round(n*100)+' / 100000)'
const X=n=>scaled('sx',n),Y=n=>scaled('sy',n),S=n=>scaled('u',n)
const group=(id,...children)=>({kind:'group',id,children})
const box=(id,...children)=>({kind:'constraints',id,children})
const slot=(x,y,w,h,body)=>({horizontal:{start:C(x),size:C(w)},vertical:{start:C(y),size:C(h)},body})
const bind=(id,fields,body)=>({kind:'let',id,bindings:Object.entries(fields).map(([as,value])=>({as,value:cel(value)})),body})
const rect=(id,x,y,w,h,fill)=>({kind:'rect',id,x:C(x),y:C(y),width:C(w),height:C(h),fill})
const disc=(id,x,y,r,fill)=>({kind:'circle',id,cx:C(x),cy:C(y),r:C(r),fill})
const span=(text,font,em,fill)=>({text,fonts:[font],language:'zh',size:C(em),fill})
const text=(id,spans,base,align='start',lineHeight='box.height')=>({kind:'story',id,frames:'box',align,direction:'ltr',lineHeight:C(lineHeight),baseline:C(base),spans})
const baseline=(em,n=38)=>'box.height / 2 + ('+em+') * '+n+' / 100'
const use=(id,component,args={})=>({id,kind:'use',component,args})
const center=(p,w)=>p+' - ('+w+') / 2'
const inline=(id,spans,base,low,high,align='start')=>({id,kind:'inline',spans,
  direction:'ltr',align,baseline:C(base),minScale:low,maxScale:C(high)})
const mark=n=>'logo * '+n+' / 250'
components.Service={
  params:{info:rec({label:'string',value:'string'}),em:'int'},
  body:inline('serviceLine',[span(cel('props.info.label + props.info.value'),'bold','props.em',gray)],
    baseline('props.em'),580,786)
}
const service=(id,label,value)=>use(id,'Service',{info:{fields:{label,value:cel(value)}},em:cel(S(62))})
const head=[
  slot(X(20),Y(10),X(880),Y(40),inline('proof',[span(cel('slug'),'regular',S(20),'#101010')],baseline(S(20)),360,1000)),
  slot(center('w / 2 - ('+mark(6)+')',mark(746)),center(Y(248.5),mark(300)),mark(746),mark(300),
    inline('number',[{...span(cel("'M' + string(line.number)"),'route',mark(343),blue),language:'en'}],
      mark(269),450,1250,'center')),
  slot(X(100),center(Y(486),S(135)),X(720),S(135),
    inline('toward',[span(cel("'开往 ' + destination"),'bold',S(105),'#000000')],baseline(S(105)),350,720)),
  slot(X(100),Y(568),X(790),Y(646)+' - '+Y(568)+' + '+Y(74),{
    kind:'tracks',id:'services',axis:'y',gap:cel(Y(646)+' - '+Y(568)+' - '+Y(74)),children:[
      {fr:1,body:service('hours','服务时间：',"svc.first + '-' + svc.last")},
      {fr:1,body:service('price','票价：',"string(svc.fareYuan) + '元'")}
    ]
  })
]
const rail=slot(X(793.3),Y(799),X(68),Y(3336),{
  id:'rail',kind:'pattern',columns:1,rows:48,tileWidth:cel('box.width'),tileHeight:cel(Y(81)),body:use('chevron','Chevron')
})
const ribbon=group('direction',
  disc('capTop',X(90),Y(836),S(30),'#00A2EA'),
  rect('ribbon',X(90)+' - '+S(30),Y(836),S(30)+' * 2',Y(533),'#00A2EA'),
  disc('capBottom',X(90),Y(1369),S(30),'#00A2EA'),
  box('ribbonLayout',
    slot(center(X(90),S(55)),Y(836),S(55),Y(480),
      text('directionText',[span([...'线路行驶方向为站点由上至下'].join('\n'),'regular',S(33),white)],Y(18.4)+' + '+S(12.5),'center',Y(36.8))),
    slot(center(X(90),S(38)),center(Y(1350),S(38)),S(38),S(38),tip)))
const rowBody=bind('rowMetrics',{
  here:'call.visitId == inst.visitId',
  color:"here ? '#0154A4' : (call.seq < current.seq ? '#008DD6' : '#FFFFFF')",
  em:Y(48)+' < '+X(54)+' ? '+Y(48)+' : '+X(54),
  badge:'em * 5 / 6',
},box('station',slot(X(180),center('box.height / 2','em * 65 / 48'),X(580),'em * 65 / 48',{
  ...inline('name',[span(cel('call.label'),'regular','em',cel('color'))],baseline('em'),450,'sx * 100 > sy * 125 ? 1250 : (sx > sy ? sx * 1000 / sy : 1000)'),
  textLimit:cel(X(480)),padding:[cel(X(10)),cel('here ? '+X(13)+' : 0')],
  background:{...rect('highlight',0,0,'box.width','box.height',yellow),when:cel('here')},
  after:{when:cel('call.station.metro'),gap:cel(X(8)),width:cel('badge'),height:cel('badge'),body:use('metro','Metro')}
})))
const repeat={kind:'repeat',id:'itinerary',repeat:{list:cel('views.calls.rows'),as:'call',key:cel('call.visitId')},layout:{kind:'stack',axis:'y'},body:rowBody}
const foot=slot(X(60),Y(4200),X(801),Y(108),inline('hotline',[
  span('市交通运输局','bold',S(57),ink),span('24','bold',S(72),ink),
  span('小时服务热线:','bold',S(57),ink),span(cel('root.operations.hotline'),'bold',S(72),ink)
],baseline(S(57),39),650,1050,'center'))
const millimetres=k=>`string(${k} / 1000) + (${k} % 1000 == 0 ? '' : ('.' + (${k} % 1000 < 10 ? '00' : (${k} % 1000 < 100 ? '0' : '')) + string(${k} % 1000)))`
const output={id:'board',width:cel('root.format.widthUm'),height:cel('root.format.heightUm'),layout:{kind:'single'},
  body:bind('panel',{
    w:'box.width',h:'box.height',sx:'w * 1000 / 921',sy:'h * 1000 / 4346',u:'sx < sy ? sx : sy',
    inst:'root.installation',line:'root.network.lines['+pattern+'.lineId]',svc:'root.operations.byPattern[inst.patternId]',
    current:'views.anchor.rows[0]',destination:'views.calls.rows[views.calls.total.count - 1].station.name',
    logo:'sx * 100 < sy * 113 ? '+X(250)+' : '+Y(282.5),
    slug:"inst.area + '_' + current.station.name + '_' + current.station.road + '_' + inst.facing + '_' + "+millimetres('w')+" + 'x' + "+millimetres('h')+" + '_' + string(inst.sheet) + '/' + string(inst.sheets)"
  },group('canvas',rect('paper',0,0,'w','h',white),
    rect('rule',0,Y(730),'w',Y(740)+' - '+Y(730),yellow),
    rect('field',0,Y(740),'w',Y(4196)+' - '+Y(740),blue),
    rect('stripe',0,Y(4196),'w','h - '+Y(4196),yellow),
    ribbon,box('layout',...head,rail,slot(0,Y(772),'w',Y(3392),repeat),foot)))}
save('board.design',{version:'design/0.7',expression:'cel-core/0.3',schema,resources,views,components,outputs:[output]})
